package dev.sapwood.conformance;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.emf.common.notify.Adapter;
import org.eclipse.emf.common.notify.Notification;
import org.eclipse.emf.common.notify.Notifier;
import org.eclipse.emf.common.notify.impl.AdapterImpl;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.common.util.Enumerator;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EDataType;
import org.eclipse.emf.ecore.EClassifier;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EOperation;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EStructuralFeature;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.InternalEObject;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EContentAdapter;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.util.InternalEList;
import org.eclipse.emf.ecore.xmi.XMLResource;
import org.eclipse.emf.ecore.xmi.impl.XMIResourceFactoryImpl;
import org.eclipse.emf.ecore.xmi.impl.XMIResourceImpl;
import org.eclipse.emfcloud.jackson.module.EMFModule;
import org.eclipse.emfcloud.jackson.resource.JsonResource;
import org.eclipse.emfcloud.jackson.resource.JsonResourceFactory;
import org.eclipse.emfcloud.jackson.resource.JsonUuidResource;

/**
 * Runs one scenario script on Java EMF and returns its trace. The script format is described in
 * {@code conformance/README.md}.
 */
final class ScenarioRunner {

  private final ObjectMapper mapper;
  private final Metamodels metamodels;
  private final Map<String, EObject> objects = new LinkedHashMap<>();
  private final Map<EObject, String> names = new IdentityHashMap<>();
  private final List<ObjectNode> notifications = new ArrayList<>();
  private final Map<String, Resource> resources = new LinkedHashMap<>();
  private final Map<Resource, String> resourceNames = new IdentityHashMap<>();
  private final ResourceSet resourceSet = new ResourceSetImpl();
  private final Map<String, Adapter> adapters = new LinkedHashMap<>();
  private final Map<Adapter, String> adapterNames = new IdentityHashMap<>();
  private final Map<String, org.eclipse.emf.ecore.change.util.ChangeRecorder> recorders = new LinkedHashMap<>();
  private final Map<String, org.eclipse.emf.ecore.change.ChangeDescription> changes = new LinkedHashMap<>();
  /** Documents a "store" step stored, by URI; null until the first such step. */
  private Map<String, byte[]> stored;
  /** The names "store" steps gave to resources that demand loading creates, by URI. */
  private final Map<String, String> demandNames = new LinkedHashMap<>();
  private EPackage metamodel;
  /** Commands a "command" step built, by name. */
  private final Map<String, org.eclipse.emf.common.command.Command> commands = new LinkedHashMap<>();
  private final Map<org.eclipse.emf.common.command.Command, String> commandNames = new IdentityHashMap<>();
  /** The EMF.Edit command inside each recording command, for what the command says of itself. */
  private final Map<org.eclipse.emf.common.command.Command, org.eclipse.emf.common.command.Command> inner =
      new IdentityHashMap<>();
  /** The editing domain and its command stack; null until the first step that needs them. */
  private org.eclipse.emf.edit.domain.AdapterFactoryEditingDomain domain;
  /** How often the command stack told its listener it changed since the last "stackState". */
  private int stackChanges;

  ScenarioRunner(ObjectMapper mapper, Metamodels metamodels) {
    this.mapper = mapper;
    this.metamodels = metamodels;
    resourceSet
        .getResourceFactoryRegistry()
        .getExtensionToFactoryMap()
        .put("*", new XMIResourceFactoryImpl());
    // A resource whose URI ends in .json is an emfjson-jackson resource, the oracle for emfjson.
    resourceSet
        .getResourceFactoryRegistry()
        .getExtensionToFactoryMap()
        .put("json", new JsonResourceFactory());
    // A resource whose URI ends in .ecore is saved the way Java EMF saves metamodels.
    resourceSet
        .getResourceFactoryRegistry()
        .getExtensionToFactoryMap()
        .put("ecore", new org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl());
  }

  /** The bytes of a fixture file, by its path in the conformance directory. */
  private byte[] fixtureBytes(JsonNode step) {
    try {
      return java.nio.file.Files.readAllBytes(metamodels.root().resolve(step.get("file").asText()));
    } catch (java.io.IOException e) {
      throw new HarnessError("cannot read fixture " + step.get("file") + ": " + e.getMessage());
    }
  }

  ObjectNode run(JsonNode scenario) {
    if (scenario.hasNonNull("metamodel")) {
      metamodel = metamodels.load(scenario.get("metamodel").asText());
      // Loading a document finds its classes through the resource set's package registry.
      resourceSet.getPackageRegistry().put(metamodel.getNsURI(), metamodel);
      // "nestedPackages": false leaves nested packages out of the registry, as Java EMF does by itself.
      if (scenario.path("nestedPackages").asBoolean(true)) {
        for (java.util.Iterator<EObject> all = metamodel.eAllContents(); all.hasNext(); ) {
          if (all.next() instanceof EPackage nested && nested.getNsURI() != null) {
            resourceSet.getPackageRegistry().put(nested.getNsURI(), nested);
          }
        }
      }
    }
    ObjectNode trace = mapper.createObjectNode();
    trace.put("scenario", scenario.get("id").asText());
    String oracle = "Java EMF " + Versions.emf();
    for (JsonNode step : scenario.get("steps")) {
      String op = step.get("op").asText();
      if (op.equals("save") || op.equals("load")) {
        // Only the scenarios that read or write emfjson name its oracle.
        oracle += ", emfjson-jackson " + Versions.emfjson();
        break;
      }
    }
    trace.put("oracle", oracle);
    ArrayNode steps = trace.putArray("steps");
    for (JsonNode step : scenario.get("steps")) {
      notifications.clear();
      ObjectNode recorded = mapper.createObjectNode();
      try {
        JsonNode result = step(step);
        if (result != null) {
          recorded.set("result", result);
        }
      } catch (HarnessError e) {
        throw e;
      } catch (RuntimeException e) {
        recorded.putObject("error").put("kind", errorKind(e));
      }
      ArrayNode list = recorded.putArray("notifications");
      if (step.path("unordered").asBoolean(false)) {
        // EMF's order within this step changes from run to run; a sorted trace stays stable.
        notifications.sort(java.util.Comparator.comparing(ObjectNode::toString));
      }
      notifications.forEach(list::add);
      steps.add(recorded);
    }
    if (metamodel != null && metamodel.eResource() != null) {
      // A setMetamodelUri step must not reach the final state or the next scenario.
      metamodel.eResource().setURI(URI.createURI(metamodel.getNsURI()));
    }
    trace.set("final", finalState());
    if (!resources.isEmpty()) {
      ObjectNode all = trace.putObject("resources");
      resources.forEach(
          (name, resource) -> {
            ObjectNode node = all.putObject(name);
            node.put("uri", resource.getURI() == null ? null : resource.getURI().toString());
            node.set("contents", encode(resource.getContents()));
          });
    }
    return trace;
  }

  // ---------------------------------------------------------------------------------------------
  // Steps

  private JsonNode step(JsonNode step) {
    String op = step.get("op").asText();
    switch (op) {
      case "create" -> {
        EObject object = EcoreUtil.create(eClass(step));
        String name = step.get("as").asText();
        objects.put(name, object);
        names.put(object, name);
        object.eAdapters().add(new Recorder());
        return null;
      }
      case "set" -> {
        EObject target = target(step);
        EStructuralFeature feature = feature(target, step);
        target.eSet(feature, decode(step.get("value"), feature));
        return null;
      }
      case "unset" -> {
        EObject target = target(step);
        target.eUnset(feature(target, step));
        return null;
      }
      case "get" -> {
        // Reads never resolve proxies unless the step says so; "resolve" is the resolving read.
        EObject target = target(step);
        Object value = raw(target, feature(target, step));
        if (step.has("index")) {
          value = ((List<?>) value).get(step.get("index").asInt());
        }
        // "as" names the object read, so later steps can use it and its notifications are recorded.
        if (step.has("as") && value instanceof EObject object && !names.containsKey(object)) {
          String name = step.get("as").asText();
          objects.put(name, object);
          names.put(object, name);
          object.eAdapters().add(new Recorder());
        }
        return encode(value);
      }
      case "resolve" -> {
        EObject target = target(step);
        Object value = target.eGet(feature(target, step), true);
        if (value instanceof Collection<?> collection) {
          collection.forEach(e -> {});
        }
        return encode(raw(target, feature(target, step)));
      }
      case "resolveAll" -> {
        if (step.has("resource")) {
          EcoreUtil.resolveAll(resource(step));
        } else {
          EcoreUtil.resolveAll(resourceSet);
        }
        return null;
      }
      case "createProxy" -> {
        EObject object = EcoreUtil.create(eClass(step));
        ((InternalEObject) object).eSetProxyURI(URI.createURI(step.get("uri").asText()));
        String name = step.get("as").asText();
        objects.put(name, object);
        names.put(object, name);
        object.eAdapters().add(new Recorder());
        return null;
      }
      case "isProxy" -> {
        return mapper.getNodeFactory().booleanNode(target(step).eIsProxy());
      }
      case "mixedFeatures" -> {
        // The features Java EMF uses for the text, comments and CDATA of mixed content.
        ArrayNode result = mapper.createArrayNode();
        for (String key : java.util.List.of("#text", "#comment", "#cdata")) {
          EStructuralFeature feature = MIXED.get(key);
          ObjectNode node = mapper.createObjectNode();
          node.put("entry", key);
          node.put("name", feature.getName());
          node.put("lowerBound", feature.getLowerBound());
          node.put("upperBound", feature.getUpperBound());
          node.put("many", feature.isMany());
          node.put("changeable", feature.isChangeable());
          node.put("derived", feature.isDerived());
          node.put("transient", feature.isTransient());
          node.put("volatile", feature.isVolatile());
          node.put("unique", feature.isUnique());
          node.put("featureID", target(step).eClass().getFeatureID(feature));
          result.add(node);
        }
        return result;
      }
      case "proxyUri" -> {
        URI uri = ((InternalEObject) target(step)).eProxyURI();
        return generated(uri == null ? null : uri.toString());
      }
      case "createResource" -> {
        URI uri = URI.createURI(step.get("uri").asText());
        Resource resource;
        if (step.path("uuids").asBoolean()) {
          // A resource that gives every object a generated ID.
          resource =
              "json".equals(uri.fileExtension())
                  ? new JsonUuidResource(uri, EMFModule.setupDefaultMapper())
                  : new XMIResourceImpl(uri) {
                    @Override
                    protected boolean useUUIDs() {
                      return true;
                    }
                  };
          resourceSet.getResources().add(resource);
        } else {
          resource = resourceSet.createResource(uri);
        }
        String name = step.get("as").asText();
        resources.put(name, resource);
        resourceNames.put(resource, name);
        resource.eAdapters().add(new Recorder());
        return null;
      }
      case "uri" -> {
        return uriCall(step);
      }
      case "setId" -> {
        EObject target = target(step);
        String id = step.get("id").isNull() ? null : step.get("id").asText();
        Resource resource = resource(step);
        if (resource instanceof JsonResource json) {
          json.setID(target, id);
        } else {
          ((XMLResource) resource).setID(target, id);
        }
        return null;
      }
      case "idOf" -> {
        EObject target = target(step);
        Resource resource = resource(step);
        String id = resource instanceof JsonResource json ? json.getID(target) : ((XMLResource) resource).getID(target);
        return generated(id);
      }
      case "save" -> {
        ObjectNode result = mapper.createObjectNode();
        JsonNode saved = saveJson(jsonResource(step), step.get("options"));
        if (step.hasNonNull("file")) {
          // A large document is compared with a fixture file in place of being recorded.
          result.put("sameAsFile", saved.equals(fixture(step)));
        } else {
          result.set("json", saved);
        }
        return result;
      }
      case "saveXmi" -> {
        // The document Java EMF's XMI resource writes, line by line.
        java.util.Map<String, Object> options = new java.util.HashMap<>();
        step.path("options")
            .fields()
            .forEachRemaining(
                option -> {
                  JsonNode value = option.getValue();
                  options.put(
                      option.getKey(),
                      value.isBoolean() ? (Object) value.asBoolean() : value.isInt() ? (Object) value.asInt() : value.asText());
                });
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        try {
          resource(step).save(out, options);
        } catch (java.io.IOException e) {
          throw new IllegalStateException(e);
        } catch (RuntimeException e) {
          // A character XML cannot hold is reported as a bare RuntimeException; name the cause.
          if (e.getClass() == RuntimeException.class && String.valueOf(e.getMessage()).contains("invalid XML character")) {
            throw new IllegalArgumentException(e.getMessage(), e);
          }
          throw e;
        }
        if (step.hasNonNull("file")) {
          // A whole file is compared byte for byte in place of being recorded.
          ObjectNode same = mapper.createObjectNode();
          same.put("sameAsFile", java.util.Arrays.equals(out.toByteArray(), fixtureBytes(step)));
          return same;
        }
        // Without the option, the document is in the encoding the resource holds: the default, or
        // the one of the document it was loaded from.
        String held =
            resource(step) instanceof org.eclipse.emf.ecore.xmi.XMLResource xml && xml.getEncoding() != null
                ? xml.getEncoding()
                : "UTF-8";
        String encoding = options.getOrDefault("ENCODING", held).toString();
        ArrayNode lines = mapper.createArrayNode();
        for (String line : out.toString(java.nio.charset.Charset.forName(encoding)).split("\n", -1)) {
          lines.add(standInAll(line));
        }
        ObjectNode result = mapper.createObjectNode();
        result.set("xml", lines);
        return result;
      }
      case "loadXmi" -> {
        // Reads an XMI document, given line by line, into the resource. "names" as for "load".
        Resource resource = resource(step);
        java.util.List<String> lines = new java.util.ArrayList<>();
        step.path("xml").forEach(line -> lines.add(line.asText()));
        String encoding = step.path("encoding").asText("UTF-8");
        byte[] bytes =
            step.hasNonNull("file")
                ? fixtureBytes(step)
                : String.join("\n", lines).getBytes(java.nio.charset.Charset.forName(encoding));
        java.util.Map<String, Object> options = new java.util.HashMap<>();
        step.path("options")
            .fields()
            .forEachRemaining(
                option -> {
                  JsonNode value = option.getValue();
                  options.put(
                      option.getKey(),
                      value.isBoolean() ? (Object) value.asBoolean() : value.isInt() ? (Object) value.asInt() : value.asText());
                });
        try {
          resource.load(new java.io.ByteArrayInputStream(bytes), options);
        } catch (java.io.IOException e) {
          // A document the reader cannot take, or took with errors: "diagnostics" says which.
          throw new IllegalArgumentException(e);
        } finally {
          if (step.hasNonNull("names")) {
            step.get("names")
                .fields()
                .forEachRemaining(
                    entry -> {
                      EObject object = resource.getEObject(entry.getValue().asText());
                      if (object == null) {
                        throw new HarnessError("nothing at " + entry.getValue().asText());
                      }
                      objects.put(entry.getKey(), object);
                      names.put(object, entry.getKey());
                      object.eAdapters().add(new Recorder());
                    });
          }
        }
        return null;
      }
      case "diagnostics" -> {
        // The kinds of the resource's errors and warnings, in order.
        ObjectNode result = mapper.createObjectNode();
        result.set("errors", encode(resource(step).getErrors()));
        result.set("warnings", encode(resource(step).getWarnings()));
        return result;
      }
      case "comparePackage" -> {
        // Whether the package a resource holds has the same canonical tree as a registered one.
        PackageDumper dumper = new PackageDumper(mapper);
        JsonNode loaded = comparable(dumper.dump(resource(step).getContents().get(0), List.of()), step);
        JsonNode registered = comparable(dumper.dump(metamodels.byNsURI(step.get("nsURI").asText()), List.of()), step);
        ObjectNode result = mapper.createObjectNode();
        ArrayNode differences = mapper.createArrayNode();
        differences("", registered, loaded, differences);
        result.put("equal", loaded.equals(registered));
        result.set("differences", differences);
        return result;
      }
      case "load" -> {
        JsonResource resource = jsonResource(step);
        try {
          configure(resource, step.get("options"));
          // A file is handed over as it is: read through the mapper, a number would become a
          // double and lose the digits an EBigDecimal keeps.
          byte[] bytes =
              step.hasNonNull("file")
                  ? java.nio.file.Files.readAllBytes(metamodels.root().resolve(step.get("file").asText()))
                  : mapper.writeValueAsBytes(step.get("json"));
          resource.load(new java.io.ByteArrayInputStream(bytes), null);
        } catch (java.io.IOException e) {
          // A document the reader cannot take, such as a value of the wrong form.
          throw new IllegalArgumentException(e);
        } finally {
          restore(resource, step.get("options"));
        }
        // "names" maps a name to the fragment of a loaded object, so later steps can use it.
        if (step.hasNonNull("names")) {
          step.get("names")
              .fields()
              .forEachRemaining(
                  entry -> {
                    EObject object = resource.getEObject(entry.getValue().asText());
                    if (object == null) {
                      throw new HarnessError("nothing at " + entry.getValue().asText());
                    }
                    objects.put(entry.getKey(), object);
                    names.put(object, entry.getKey());
                    object.eAdapters().add(new Recorder());
                  });
        }
        return null;
      }
      case "resourceAdd" -> {
        EObject value = object(step.get("value").get("ref").asText());
        if (step.has("index")) {
          resource(step).getContents().add(step.get("index").asInt(), value);
          return null;
        }
        return mapper.getNodeFactory().booleanNode(resource(step).getContents().add(value));
      }
      case "adapterCount" -> {
        return mapper.getNodeFactory().numberNode(target(step).eAdapters().size());
      }
      case "unload" -> {
        resource(step).unload();
        return null;
      }
      case "setMetamodelUri" -> {
        // Where the scenario's metamodel is stored, for what a document says about its location.
        // A null puts it back under its namespace URI. The run puts it back at the end.
        metamodel
            .eResource()
            .setURI(URI.createURI(step.get("uri").isNull() ? metamodel.getNsURI() : step.get("uri").asText()));
        return null;
      }
      case "setUri" -> {
        resource(step).setURI(step.get("uri").isNull() ? null : URI.createURI(step.get("uri").asText()));
        return null;
      }
      case "resourceUri" -> {
        URI uri = resource(step).getURI();
        return uri == null ? mapper.nullNode() : mapper.getNodeFactory().textNode(uri.toString());
      }
      case "beginRecording" -> {
        // Starts a change recorder on the resource set, or on the resources or objects listed.
        List<Object> roots = new ArrayList<>();
        if (step.has("resources")) {
          step.get("resources").forEach(name -> roots.add(resources.get(name.asText())));
        }
        if (step.has("objects")) {
          step.get("objects").forEach(name -> roots.add(objects.get(name.asText())));
        }
        if (roots.isEmpty()) {
          roots.add(resourceSet);
        }
        org.eclipse.emf.ecore.change.util.ChangeRecorder recorder = new org.eclipse.emf.ecore.change.util.ChangeRecorder();
        recorder.beginRecording(roots);
        recorders.put(step.get("as").asText(), recorder);
        return null;
      }
      case "endRecording" -> {
        org.eclipse.emf.ecore.change.ChangeDescription change = recorders.get(step.get("recorder").asText()).endRecording();
        changes.put(step.get("as").asText(), change);
        return encodeChange(change);
      }
      case "summarize" -> {
        // What has been recorded so far, without ending the recording.
        return encodeChange(recorders.get(step.get("recorder").asText()).summarize());
      }
      case "isRecording" -> {
        return mapper.getNodeFactory().booleanNode(recorders.get(step.get("recorder").asText()).isRecording());
      }
      case "saveChange" -> {
        // The change description in the Sapwood Protocol's change format, as Sapwood for Java
        // writes it from a resource at `uri`.
        byte[] document =
            dev.sapwood.protocol.ChangeFormat.write(
                changes.get(step.get("change").asText()), URI.createURI(step.get("uri").asText()), resourceSet);
        try {
          return standIns(mapper.readTree(document));
        } catch (java.io.IOException e) {
          throw new IllegalStateException(e);
        }
      }
      case "loadChange" -> {
        // Writes the change description `from` at `uri` and reads it back as a new one, named
        // `as`: what a change description is after it crossed the wire. Sapwood for Java
        // resolves its references, as Sapwood for TypeScript does when it reads one.
        URI uri = URI.createURI(step.get("uri").asText());
        byte[] document =
            dev.sapwood.protocol.ChangeFormat.write(changes.get(step.get("from").asText()), uri, resourceSet);
        changes.put(step.get("as").asText(), dev.sapwood.protocol.ChangeFormat.read(document, uri, resourceSet));
        return null;
      }
      case "describeChange" -> {
        return encodeChange(changes.get(step.get("change").asText()));
      }
      case "applyChange" -> {
        changes.get(step.get("change").asText()).apply();
        return encodeChange(changes.get(step.get("change").asText()));
      }
      case "applyAndReverse" -> {
        changes.get(step.get("change").asText()).applyAndReverse();
        return encodeChange(changes.get(step.get("change").asText()));
      }
      case "store" -> {
        // Puts a document where the resource set reads from, so that resolving a proxy can load
        // it on demand; without "xml" nothing is stored. "as" names the resource that demand
        // loading creates for this URI, and its notifications are recorded from then on.
        if (stored == null) {
          stored = new LinkedHashMap<>();
          resourceSet.getURIConverter().getURIHandlers().add(0, new StoreHandler());
          resourceSet.eAdapters().add(new DemandNamer());
        }
        String uri = step.get("uri").asText();
        if (step.has("xml")) {
          List<String> lines = new ArrayList<>();
          step.get("xml").forEach(line -> lines.add(line.asText()));
          stored.put(uri, String.join("\n", lines).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        if (step.hasNonNull("as")) {
          demandNames.put(uri, step.get("as").asText());
        }
        return null;
      }
      case "loadStored" -> {
        // Loads the resource from where its URI is stored.
        Resource resource = resource(step);
        try {
          resource.load(null);
        } catch (java.io.IOException e) {
          // Nothing stored, or a document the reader cannot take: "diagnostics" says which.
          throw new IllegalArgumentException(e);
        } finally {
          if (step.hasNonNull("names")) {
            step.get("names")
                .fields()
                .forEachRemaining(
                    entry -> {
                      EObject object = resource.getEObject(entry.getValue().asText());
                      if (object == null) {
                        throw new HarnessError("nothing at " + entry.getValue().asText());
                      }
                      objects.put(entry.getKey(), object);
                      names.put(object, entry.getKey());
                      object.eAdapters().add(new Recorder());
                    });
          }
        }
        return null;
      }
      case "findResource" -> {
        // Never loads or creates: only a resource the set already has.
        return encodeResource(resourceSet.getResource(URI.createURI(step.get("uri").asText()), false));
      }
      case "isLoaded" -> {
        return mapper.getNodeFactory().booleanNode(resource(step).isLoaded());
      }
      case "setModified" -> {
        resource(step).setModified(step.get("value").asBoolean());
        return null;
      }
      case "isModified" -> {
        return mapper.getNodeFactory().booleanNode(resource(step).isModified());
      }
      case "setTrackingModification" -> {
        resource(step).setTrackingModification(step.get("value").asBoolean());
        return null;
      }
      case "isTrackingModification" -> {
        return mapper.getNodeFactory().booleanNode(resource(step).isTrackingModification());
      }
      case "resourceRemove" -> {
        EObject value = object(step.get("value").get("ref").asText());
        return mapper.getNodeFactory().booleanNode(resource(step).getContents().remove(value));
      }
      case "resourceAddAll" -> {
        List<EObject> values = new ArrayList<>();
        step.get("values").forEach(value -> values.add(object(value.get("ref").asText())));
        EList<EObject> contents = resource(step).getContents();
        boolean changed =
            step.has("index") ? contents.addAll(step.get("index").asInt(), values) : contents.addAll(values);
        return mapper.getNodeFactory().booleanNode(changed);
      }
      case "resourceRemoveAll" -> {
        List<EObject> values = new ArrayList<>();
        step.get("values").forEach(value -> values.add(object(value.get("ref").asText())));
        return mapper.getNodeFactory().booleanNode(resource(step).getContents().removeAll(values));
      }
      case "resourceRemoveAt" -> {
        return encode(resource(step).getContents().remove(step.get("index").asInt()));
      }
      case "resourceSetAt" -> {
        EObject value = object(step.get("value").get("ref").asText());
        return encode(resource(step).getContents().set(step.get("index").asInt(), value));
      }
      case "resourceMove" -> {
        return encode(resource(step).getContents().move(step.get("to").asInt(), step.get("from").asInt()));
      }
      case "resourceClear" -> {
        resource(step).getContents().clear();
        return null;
      }
      case "resourceContents" -> {
        return encode(resource(step).getContents());
      }
      case "resourceOf" -> {
        return encodeResource(target(step).eResource());
      }
      case "fragment" -> {
        EObject target = target(step);
        Resource resource = target.eResource();
        return resource == null ? mapper.nullNode() : generated(resource.getURIFragment(target));
      }
      case "objectAt" -> {
        // "fragment" is text, or { "idOf": name } for the ID that object has in the resource now.
        Resource resource = resource(step);
        JsonNode fragment = step.get("fragment");
        if (fragment.isObject()) {
          EObject named = objects.get(fragment.get("idOf").asText());
          String id = resource instanceof JsonResource json ? json.getID(named) : ((XMLResource) resource).getID(named);
          if (id == null) {
            throw new HarnessError(fragment.get("idOf") + " has no ID in " + step.get("resource"));
          }
          return encode(resource.getEObject(id));
        }
        return encode(resource.getEObject(fragment.asText()));
      }
      case "isSet" -> {
        EObject target = target(step);
        return mapper.getNodeFactory().booleanNode(target.eIsSet(feature(target, step)));
      }
      case "add" -> {
        EObject target = target(step);
        EStructuralFeature feature = feature(target, step);
        EList<Object> list = list(target, feature);
        Object value = decode(step.get("value"), feature);
        if (step.has("index")) {
          list.add(step.get("index").asInt(), value);
          return null;
        }
        return mapper.getNodeFactory().booleanNode(list.add(value));
      }
      case "addAll" -> {
        EObject target = target(step);
        EStructuralFeature feature = feature(target, step);
        EList<Object> list = list(target, feature);
        List<Object> values = decodeAll(step.get("values"), feature);
        boolean changed =
            step.has("index") ? list.addAll(step.get("index").asInt(), values) : list.addAll(values);
        return mapper.getNodeFactory().booleanNode(changed);
      }
      case "setAt" -> {
        EObject target = target(step);
        EStructuralFeature feature = feature(target, step);
        return encode(
            list(target, feature).set(step.get("index").asInt(), decode(step.get("value"), feature)));
      }
      case "remove" -> {
        EObject target = target(step);
        EStructuralFeature feature = feature(target, step);
        return mapper
            .getNodeFactory()
            .booleanNode(list(target, feature).remove(decode(step.get("value"), feature)));
      }
      case "removeAt" -> {
        EObject target = target(step);
        return encode(list(target, feature(target, step)).remove(step.get("index").asInt()));
      }
      case "removeAll" -> {
        EObject target = target(step);
        EStructuralFeature feature = feature(target, step);
        return mapper
            .getNodeFactory()
            .booleanNode(list(target, feature).removeAll(decodeAll(step.get("values"), feature)));
      }
      case "move" -> {
        EObject target = target(step);
        return encode(
            list(target, feature(target, step))
                .move(step.get("to").asInt(), step.get("from").asInt()));
      }
      case "clear" -> {
        EObject target = target(step);
        list(target, feature(target, step)).clear();
        return null;
      }
      case "contents" -> {
        // Like "get", these reads never resolve proxies.
        return encode(((InternalEList<EObject>) target(step).eContents()).basicList());
      }
      case "allContents" -> {
        List<EObject> all = new ArrayList<>();
        collectContents(target(step), all);
        return encode(all);
      }
      case "crossReferences" -> {
        return encode(((InternalEList<EObject>) target(step).eCrossReferences()).basicList());
      }
      case "addAdapter", "addContentAdapter" -> {
        String name = step.get("as").asText();
        // A name used before attaches that same adapter again.
        Adapter adapter = adapters.get(name);
        if (adapter == null) {
          List<String> observe = new ArrayList<>();
          if (step.has("observe")) {
            step.get("observe").forEach(o -> observe.add(o.asText()));
          }
          boolean withIndex = step.has("observeIndex") && step.get("observeIndex").asBoolean();
          adapter =
              op.equals("addAdapter")
                  ? new Recorder(name, observe, withIndex)
                  : new ContentRecorder(name, observe, withIndex);
          adapters.put(name, adapter);
          adapterNames.put(adapter, name);
        }
        notifier(step).eAdapters().add(adapter);
        return null;
      }
      case "removeAdapter" -> {
        return mapper.getNodeFactory().booleanNode(notifier(step).eAdapters().remove(adapter(step)));
      }
      case "adapterTargets" -> {
        // The named objects and resources the adapter is attached to, in creation order.
        Adapter adapter = adapter(step);
        ArrayNode result = mapper.createArrayNode();
        objects.values().stream().filter(o -> o.eAdapters().contains(adapter)).forEach(o -> result.add(encode(o)));
        resources.values().stream().filter(r -> r.eAdapters().contains(adapter)).forEach(r -> result.add(encode(r)));
        return result;
      }
      case "setDeliver" -> {
        notifier(step).eSetDeliver(step.get("value").asBoolean());
        return null;
      }
      case "deliver" -> {
        return mapper.getNodeFactory().booleanNode(notifier(step).eDeliver());
      }
      case "container" -> {
        return containerOf(target(step));
      }
      case "operations" -> {
        // Everything Ecore's API says about a class's operations and their IDs.
        EClass eClass = eClass(step);
        ObjectNode result = mapper.createObjectNode();
        result.put("count", eClass.getOperationCount());
        ArrayNode all = result.putArray("all");
        for (EOperation operation : eClass.getEAllOperations()) {
          ObjectNode node = all.addObject();
          node.put("operation", operationLabel(operation));
          node.put("id", eClass.getOperationID(operation));
          node.put("ownId", operation.getOperationID());
          EOperation override = eClass.getOverride(operation);
          node.set("override", override == null ? mapper.nullNode() : mapper.getNodeFactory().textNode(operationLabel(override)));
          ArrayNode overrides = node.putArray("isOverrideOf");
          for (EOperation other : eClass.getEAllOperations()) {
            if (operation.isOverrideOf(other)) {
              overrides.add(operationLabel(other));
            }
          }
        }
        ArrayNode byId = result.putArray("byId");
        for (int id = -1; id <= eClass.getOperationCount(); id++) {
          EOperation operation = eClass.getEOperation(id);
          byId.add(operation == null ? null : operationLabel(operation));
        }
        return result;
      }
      case "convert" -> {
        // A literal read as a value of a data type, and that value written back as text.
        EDataType type = (EDataType) metamodelObject(step.get("dataType").asText());
        JsonNode literal = step.get("literal");
        Object value = EcoreUtil.createFromString(type, literal == null || literal.isNull() ? null : literal.asText());
        ObjectNode result = mapper.createObjectNode();
        boolean plain =
            value == null
                || value instanceof String
                || value instanceof Boolean
                || value instanceof Number
                || value instanceof Character
                || value instanceof java.util.Date
                || value instanceof byte[]
                || value instanceof Enumerator;
        if (plain) {
          result.set("value", encode(value));
        } else {
          result.put("opaque", true);
        }
        result.put("literal", EcoreUtil.convertToString(type, value));
        return result;
      }
      case "invoke" -> {
        JsonNode targetNode = step.get("target");
        EObject target =
            !targetNode.isObject()
                ? target(step)
                : targetNode.has("factory")
                    ? metamodels.byNsURI(targetNode.get("factory").asText()).getEFactoryInstance()
                    : metamodelObject(targetNode.get("uri").asText());
        EOperation operation = (EOperation) metamodelObject(step.get("operation").asText());
        EList<Object> arguments = new org.eclipse.emf.common.util.BasicEList<>();
        JsonNode args = step.path("args");
        for (int i = 0; i < args.size(); i++) {
          arguments.add(argument(args.get(i), i < operation.getEParameters().size() ? operation.getEParameters().get(i).getEType() : null));
        }
        Object result;
        try {
          result = target.eInvoke(operation, step.path("nullArgs").asBoolean(false) ? null : arguments);
        } catch (java.lang.reflect.InvocationTargetException e) {
          throw new InvocationFailure(e.getCause());
        }
        if (result instanceof java.util.Iterator<?> iterator) {
          List<Object> list = new ArrayList<>();
          iterator.forEachRemaining(list::add);
          result = list;
        }
        return encode(result);
      }
      case "featureIds" -> {
        ArrayNode result = mapper.createArrayNode();
        for (EStructuralFeature feature : eClass(step).getEAllStructuralFeatures()) {
          result.add(feature.getName());
        }
        return result;
      }
      case "metamodelHash" -> {
        // Sapwood for Java's hash of a registered package (ADR 0038).
        return mapper.getNodeFactory()
            .textNode(dev.sapwood.protocol.MetamodelHash.of(metamodels.byNsURI(step.get("nsURI").asText())));
      }
      case "dumpPackage" -> {
        List<String> exclude = new ArrayList<>();
        if (step.has("exclude")) {
          step.get("exclude").forEach(e -> exclude.add(e.asText()));
        }
        return new PackageDumper(mapper).dump(metamodels.byNsURI(step.get("nsURI").asText()), exclude);
      }
      case "command" -> {
        // A command built with EMF.Edit's constructor for its kind, named for later steps.
        // Sapwood undoes by recording, as the specification asks; so the EMF.Edit command runs inside
        // EMF.Edit's own ChangeCommand, which records it with Java EMF's change model and undoes
        // and redoes by applying what it recorded. A compound holds such commands.
        org.eclipse.emf.common.command.Command edit = command(step);
        org.eclipse.emf.common.command.Command command =
            step.get("kind").asText().equals("compound") ? edit : recording(edit, recordingRoots(step));
        String name = step.get("as").asText();
        commands.put(name, command);
        commandNames.put(command, name);
        inner.put(command, edit);
        ObjectNode result = mapper.createObjectNode();
        result.put("canExecute", edit.canExecute());
        return result;
      }
      case "commandState" -> {
        org.eclipse.emf.common.command.Command recorded = namedCommand(step.get("command").asText());
        org.eclipse.emf.common.command.Command command = inner.get(recorded);
        ObjectNode result = mapper.createObjectNode();
        result.put("canExecute", command.canExecute());
        result.put("canUndo", recorded.canUndo());
        result.set("result", encode(new ArrayList<>(command.getResult())));
        result.set("affectedObjects", encode(new ArrayList<>(command.getAffectedObjects())));
        return result;
      }
      case "validate" -> {
        // Java EMF's Diagnostician on one object and its contents, as a tree.
        return encodeDiagnostic(org.eclipse.emf.ecore.util.Diagnostician.INSTANCE.validate(target(step)));
      }
      case "stackExecute" -> {
        domain().getCommandStack().execute(namedCommand(step.get("command").asText()));
        return null;
      }
      case "stackUndo" -> {
        domain().getCommandStack().undo();
        return null;
      }
      case "stackRedo" -> {
        domain().getCommandStack().redo();
        return null;
      }
      case "saveIsDone" -> {
        ((org.eclipse.emf.common.command.BasicCommandStack) domain().getCommandStack()).saveIsDone();
        return null;
      }
      case "flush" -> {
        domain().getCommandStack().flush();
        return null;
      }
      case "stackState" -> {
        org.eclipse.emf.common.command.BasicCommandStack stack =
            (org.eclipse.emf.common.command.BasicCommandStack) domain().getCommandStack();
        ObjectNode result = mapper.createObjectNode();
        result.put("canUndo", stack.canUndo());
        result.put("canRedo", stack.canRedo());
        result.put("isSaveNeeded", stack.isSaveNeeded());
        result.put("undoCommand", commandName(stack.getUndoCommand()));
        result.put("redoCommand", commandName(stack.getRedoCommand()));
        result.put("mostRecentCommand", commandName(stack.getMostRecentCommand()));
        result.put("changes", stackChanges);
        stackChanges = 0;
        return result;
      }
      case "setReadOnly" -> {
        domain().getResourceToReadOnlyMap().put(resource(step), step.get("readOnly").asBoolean());
        return null;
      }
      default -> throw new HarnessError("unknown op " + op);
    }
  }

  /** The document in the fixture file a step names, relative to the conformance directory. */
  private JsonNode fixture(JsonNode step) {
    try {
      return mapper.readTree(metamodels.root().resolve(step.get("file").asText()).toFile());
    } catch (java.io.IOException e) {
      throw new HarnessError("cannot read fixture " + step.get("file") + ": " + e.getMessage());
    }
  }

  /**
   * A package tree prepared for comparison: without the annotations whose source the step lists
   * under "ignoreAnnotations", with its classifiers in name order when "classifiersByName" is set, and
   * with the details of each annotation in key order when "detailsByKey" is set.
   */
  private JsonNode comparable(JsonNode tree, JsonNode step) {
    List<String> ignored = new ArrayList<>();
    step.path("ignoreAnnotations").forEach(source -> ignored.add(source.asText()));
    JsonNode result = withoutAnnotations(tree, ignored, step.path("detailsByKey").asBoolean());
    if (step.path("classifiersByName").asBoolean() && result.has("eClassifiers")) {
      List<JsonNode> classifiers = new ArrayList<>();
      result.get("eClassifiers").forEach(classifiers::add);
      classifiers.sort(java.util.Comparator.comparing(c -> c.get("name").asText()));
      ((ObjectNode) result).set("eClassifiers", mapper.createArrayNode().addAll(classifiers));
    }
    return result;
  }

  private JsonNode withoutAnnotations(JsonNode node, List<String> ignored, boolean detailsByKey) {
    if (node.isArray()) {
      ArrayNode out = mapper.createArrayNode();
      node.forEach(element -> out.add(withoutAnnotations(element, ignored, detailsByKey)));
      return out;
    }
    if (!node.isObject()) {
      return node;
    }
    ObjectNode out = mapper.createObjectNode();
    node.fields()
        .forEachRemaining(
            field -> {
              if (field.getKey().equals("eAnnotations")) {
                ArrayNode kept = mapper.createArrayNode();
                field.getValue()
                    .forEach(
                        annotation -> {
                          if (!ignored.contains(annotation.path("source").asText())) {
                            kept.add(withoutAnnotations(annotation, ignored, detailsByKey));
                          }
                        });
                // A feature that is not set is left out of a tree.
                if (kept.size() > 0) {
                  out.set(field.getKey(), kept);
                }
              } else if (field.getKey().equals("details") && detailsByKey) {
                // An entry's place shows in its "$id", so that goes too.
                List<JsonNode> entries = new ArrayList<>();
                field.getValue()
                    .forEach(
                        entry -> {
                          ObjectNode copy = entry.deepCopy();
                          copy.remove("$id");
                          entries.add(copy);
                        });
                entries.sort(java.util.Comparator.comparing(e -> e.path("key").asText()));
                out.set(field.getKey(), mapper.createArrayNode().addAll(entries));
              } else {
                out.set(field.getKey(), withoutAnnotations(field.getValue(), ignored, detailsByKey));
              }
            });
    return out;
  }

  /** Lists where two trees differ, as paths with the two values; at most ten. */
  private static void differences(String path, JsonNode want, JsonNode got, ArrayNode out) {
    if (out.size() >= 10 || java.util.Objects.equals(want, got)) {
      return;
    }
    if (want != null && got != null && want.isObject() && got.isObject()) {
      java.util.Set<String> names = new java.util.LinkedHashSet<>();
      want.fieldNames().forEachRemaining(names::add);
      got.fieldNames().forEachRemaining(names::add);
      for (String name : names) {
        differences(path + "/" + name, want.get(name), got.get(name), out);
      }
      return;
    }
    if (want != null && got != null && want.isArray() && got.isArray() && want.size() == got.size()) {
      for (int i = 0; i < want.size(); i++) {
        differences(path + "/" + i, want.get(i), got.get(i), out);
      }
      return;
    }
    String text = path + ": " + want + " != " + got;
    out.add(text.length() > 300 ? text.substring(0, 300) : text);
  }

  /** A mistake in the scenario script itself, never recorded as an EMF error. */
  static final class HarnessError extends RuntimeException {
    HarnessError(String message) {
      super(message);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Lookup

  private EClass eClass(JsonNode step) {
    if (step.has("classObject")) {
      // A class read with a step, such as loadXmi, named like any other object.
      return (EClass) object(step.get("classObject").asText());
    }
    EPackage pkg = step.has("package") ? metamodels.byNsURI(step.get("package").asText()) : metamodel;
    EClass eClass = (EClass) pkg.getEClassifier(step.get("class").asText());
    if (eClass == null) {
      throw new HarnessError("unknown class " + step.get("class"));
    }
    return eClass;
  }

  /** An object of a registered metamodel, by {@code nsURI#fragment}. */
  private EObject metamodelObject(String uri) {
    int hash = uri.indexOf('#');
    EPackage pkg = hash < 0 ? null : metamodels.byNsURI(uri.substring(0, hash));
    EObject object = pkg == null ? null : pkg.eResource().getEObject(uri.substring(hash + 1));
    if (object == null) {
      throw new HarnessError("unknown metamodel object " + uri);
    }
    return object;
  }

  private Resource resource(JsonNode step) {
    Resource resource = resources.get(step.get("resource").asText());
    if (resource == null) {
      throw new HarnessError("unknown resource " + step.get("resource"));
    }
    return resource;
  }

  private JsonResource jsonResource(JsonNode step) {
    if (resource(step) instanceof JsonResource json) {
      return json;
    }
    throw new HarnessError("resource " + step.get("resource") + " needs a URI ending in .json");
  }

  /** What emfjson-jackson writes for the resource, with its defaults or the given module features. */
  private JsonNode saveJson(JsonResource resource, JsonNode options) {
    configure(resource, options);
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    try {
      resource.save(out, null);
      return standIns(mapper.readTree(out.toByteArray()));
    } catch (java.io.IOException e) {
      throw new IllegalStateException(e);
    } finally {
      restore(resource, options);
    }
  }

  /** Gives the resource a mapper with the given module features, for one save or load. */
  private static void configure(JsonResource resource, JsonNode options) {
    if (options != null && options.isObject()) {
      EMFModule module = new EMFModule();
      options
          .fields()
          .forEachRemaining(
              option -> module.configure(EMFModule.Feature.valueOf(option.getKey()), option.getValue().asBoolean()));
      ObjectMapper configured = new ObjectMapper();
      configured.registerModule(module);
      resource.setObjectMapper(configured);
    }
  }

  private static void restore(JsonResource resource, JsonNode options) {
    if (options != null && options.isObject()) {
      resource.setObjectMapper(EMFModule.setupDefaultMapper());
    }
  }

  private static String text(JsonNode node) {
    return node == null || node.isNull() ? null : node.asText();
  }

  private JsonNode textNode(String value) {
    return value == null ? mapper.nullNode() : mapper.getNodeFactory().textNode(value);
  }

  private JsonNode uriNode(URI uri) {
    return uri == null ? mapper.nullNode() : mapper.getNodeFactory().textNode(uri.toString());
  }

  /** One call on Java EMF's URI: "call" names it, "value" is the URI text, "args" the arguments. */
  private JsonNode uriCall(JsonNode step) {
    String call = step.get("call").asText();
    JsonNode args = step.path("args");
    String value = text(step.get("value"));
    switch (call) {
      case "encodeSegment":
        return textNode(URI.encodeSegment(value, args.get(0).asBoolean()));
      case "encodeFragment":
        return textNode(URI.encodeFragment(value, args.get(0).asBoolean()));
      case "encodeQuery":
        return textNode(URI.encodeQuery(value, args.get(0).asBoolean()));
      case "encodeAuthority":
        return textNode(URI.encodeAuthority(value, args.get(0).asBoolean()));
      case "encodeOpaquePart":
        return textNode(URI.encodeOpaquePart(value, args.get(0).asBoolean()));
      case "decode":
        return textNode(URI.decode(value));
      case "createEncoded":
        return uriNode(URI.createURI(value, args.get(0).asBoolean()));
      case "createHierarchical": {
        String[] segments = null;
        if (args.get(3).isArray()) {
          segments = new String[args.get(3).size()];
          for (int i = 0; i < segments.length; i++) {
            segments[i] = args.get(3).get(i).asText();
          }
        }
        return uriNode(
            URI.createHierarchicalURI(
                text(args.get(0)), text(args.get(1)), text(args.get(2)), segments, text(args.get(4)), text(args.get(5))));
      }
      case "createGeneric":
        return uriNode(URI.createGenericURI(text(args.get(0)), text(args.get(1)), text(args.get(2))));
      case "createPlatformResource":
        return uriNode(URI.createPlatformResourceURI(value, args.get(0).asBoolean()));
      default:
        break;
    }
    URI uri = URI.createURI(value);
    switch (call) {
      case "parts": {
        ObjectNode out = mapper.createObjectNode();
        out.put("text", uri.toString());
        out.put("scheme", uri.scheme());
        out.put("opaquePart", uri.opaquePart());
        out.put("authority", uri.authority());
        out.put("userInfo", uri.userInfo());
        out.put("host", uri.host());
        out.put("port", uri.port());
        out.put("device", uri.device());
        ArrayNode segments = out.putArray("segments");
        uri.segmentsList().forEach(segments::add);
        out.put("path", uri.path());
        out.put("devicePath", uri.devicePath());
        out.put("query", uri.query());
        out.put("fragment", uri.fragment());
        out.put("lastSegment", uri.lastSegment());
        out.put("fileExtension", uri.fileExtension());
        ArrayNode flags = out.putArray("flags");
        Map<String, Boolean> all = new LinkedHashMap<>();
        all.put("relative", uri.isRelative());
        all.put("hierarchical", uri.isHierarchical());
        all.put("authority", uri.hasAuthority());
        all.put("opaquePart", uri.hasOpaquePart());
        all.put("device", uri.hasDevice());
        all.put("path", uri.hasPath());
        all.put("absolutePath", uri.hasAbsolutePath());
        all.put("relativePath", uri.hasRelativePath());
        all.put("emptyPath", uri.hasEmptyPath());
        all.put("query", uri.hasQuery());
        all.put("fragment", uri.hasFragment());
        all.put("currentDocumentReference", uri.isCurrentDocumentReference());
        all.put("empty", uri.isEmpty());
        all.put("file", uri.isFile());
        all.put("platform", uri.isPlatform());
        all.put("platformResource", uri.isPlatformResource());
        all.put("platformPlugin", uri.isPlatformPlugin());
        all.put("archive", uri.isArchive());
        all.put("trailingPathSeparator", uri.hasTrailingPathSeparator());
        all.put("prefix", uri.isPrefix());
        all.forEach(
            (name, set) -> {
              if (set) {
                flags.add(name);
              }
            });
        return out;
      }
      case "resolve":
        return uriNode(
            args.size() > 1
                ? uri.resolve(URI.createURI(args.get(0).asText()), args.get(1).asBoolean())
                : uri.resolve(URI.createURI(args.get(0).asText())));
      case "deresolve":
        return uriNode(
            args.size() > 1
                ? uri.deresolve(
                    URI.createURI(args.get(0).asText()),
                    args.get(1).asBoolean(),
                    args.get(2).asBoolean(),
                    args.get(3).asBoolean())
                : uri.deresolve(URI.createURI(args.get(0).asText())));
      case "appendSegment":
        return uriNode(uri.appendSegment(args.get(0).asText()));
      case "appendSegments": {
        String[] segments = new String[args.get(0).size()];
        for (int i = 0; i < segments.length; i++) {
          segments[i] = args.get(0).get(i).asText();
        }
        return uriNode(uri.appendSegments(segments));
      }
      case "trimSegments":
        return uriNode(uri.trimSegments(args.get(0).asInt()));
      case "segment":
        return textNode(uri.segment(args.get(0).asInt()));
      case "appendFragment":
        return uriNode(uri.appendFragment(text(args.get(0))));
      case "trimFragment":
        return uriNode(uri.trimFragment());
      case "appendQuery":
        return uriNode(uri.appendQuery(text(args.get(0))));
      case "trimQuery":
        return uriNode(uri.trimQuery());
      case "appendFileExtension":
        return uriNode(uri.appendFileExtension(args.get(0).asText()));
      case "trimFileExtension":
        return uriNode(uri.trimFileExtension());
      case "replacePrefix":
        return uriNode(uri.replacePrefix(URI.createURI(args.get(0).asText()), URI.createURI(args.get(1).asText())));
      case "toPlatformString":
        return textNode(uri.toPlatformString(args.get(0).asBoolean()));
      case "equals":
        return mapper.getNodeFactory().booleanNode(uri.equals(URI.createURI(args.get(0).asText())));
      default:
        throw new HarnessError("unknown URI call " + call);
    }
  }

  /** Generated IDs seen so far, in order: a trace names each by its position, as "<id:1>". */
  private final List<String> generatedIds = new ArrayList<>();

  private static final java.util.regex.Pattern GENERATED_ID =
      java.util.regex.Pattern.compile("(^|#)(_[A-Za-z0-9_-]{22})$");

  /** A fragment or ID as text, with a generated ID replaced by its stand-in. */
  private JsonNode generated(String value) {
    return value == null ? mapper.nullNode() : mapper.getNodeFactory().textNode(standIn(value));
  }

  private String standIn(String value) {
    java.util.regex.Matcher matcher = GENERATED_ID.matcher(value);
    if (!matcher.find()) {
      return value;
    }
    String id = matcher.group(2);
    if (!generatedIds.contains(id)) {
      generatedIds.add(id);
    }
    return value.substring(0, matcher.start(2)) + "<id:" + (generatedIds.indexOf(id) + 1) + ">";
  }

  private static final java.util.regex.Pattern GENERATED_ID_ANYWHERE =
      java.util.regex.Pattern.compile("(?<![A-Za-z0-9_-])_[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])");

  /** A text with every generated ID in it replaced by its stand-in. */
  private String standInAll(String text) {
    return GENERATED_ID_ANYWHERE
        .matcher(text)
        .replaceAll(
            match -> {
              if (!generatedIds.contains(match.group())) {
                generatedIds.add(match.group());
              }
              return "<id:" + (generatedIds.indexOf(match.group()) + 1) + ">";
            });
  }

  /** Replaces generated IDs in every string of a document, in document order. */
  private JsonNode standIns(JsonNode node) {
    if (node.isTextual()) {
      return mapper.getNodeFactory().textNode(standIn(node.asText()));
    }
    if (node.isArray()) {
      ArrayNode out = mapper.createArrayNode();
      node.forEach(element -> out.add(standIns(element)));
      return out;
    }
    if (node.isObject()) {
      ObjectNode out = mapper.createObjectNode();
      node.fields().forEachRemaining(field -> out.set(field.getKey(), standIns(field.getValue())));
      return out;
    }
    return node;
  }

  /** The feature's value without resolving proxies. */
  private static Object raw(EObject target, EStructuralFeature feature) {
    Object value = target.eGet(feature, false);
    return value instanceof InternalEList<?> list ? list.basicList() : value;
  }

  private JsonNode encodeResource(Resource resource) {
    if (resource == null) {
      return mapper.nullNode();
    }
    ObjectNode node = mapper.createObjectNode();
    node.put("resource", resourceNames.get(resource));
    return node;
  }

  /** The object or resource a step about adapters names. */
  private Notifier notifier(JsonNode step) {
    return step.hasNonNull("resource") ? resource(step) : target(step);
  }

  private Adapter adapter(JsonNode step) {
    Adapter adapter = adapters.get(step.get("adapter").asText());
    if (adapter == null) {
      throw new HarnessError("unknown adapter " + step.get("adapter").asText());
    }
    return adapter;
  }

  private static void collectContents(EObject object, List<EObject> all) {
    for (EObject child : ((InternalEList<EObject>) object.eContents()).basicList()) {
      all.add(child);
      collectContents(child, all);
    }
  }

  private org.eclipse.emf.edit.domain.AdapterFactoryEditingDomain domain() {
    if (domain == null) {
      org.eclipse.emf.common.command.BasicCommandStack stack = new org.eclipse.emf.common.command.BasicCommandStack();
      stack.addCommandStackListener(event -> stackChanges++);
      domain =
          new org.eclipse.emf.edit.domain.AdapterFactoryEditingDomain(
              new org.eclipse.emf.edit.provider.ComposedAdapterFactory(
                  new org.eclipse.emf.edit.provider.ReflectiveItemProviderAdapterFactory()), stack, resourceSet);
      domain.setResourceToReadOnlyMap(new java.util.HashMap<>());
    }
    return domain;
  }

  /** An EMF.Edit command run inside a ChangeCommand that records on the given notifiers. */
  private static org.eclipse.emf.common.command.Command recording(
      org.eclipse.emf.common.command.Command edit, Collection<Notifier> roots) {
    return new org.eclipse.emf.edit.command.ChangeCommand(roots) {
      @Override
      protected boolean prepare() {
        return edit.canExecute();
      }

      @Override
      protected void doExecute() {
        edit.execute();
      }

      @Override
      public Collection<?> getResult() {
        return edit.getResult();
      }

      @Override
      public Collection<?> getAffectedObjects() {
        return edit.getAffectedObjects();
      }
    };
  }

  /**
   * What a command's changes are recorded on, as Sapwood records them: the resource set, and the
   * root (or its resource) of any object the command changes or moves that is outside it.
   */
  private Collection<Notifier> recordingRoots(JsonNode step) {
    List<Notifier> roots = new ArrayList<>();
    roots.add(resourceSet);
    List<Object> involved = new ArrayList<>();
    if (step.has("target")) {
      involved.add(target(step));
    }
    for (String key : List.of("value", "values")) {
      JsonNode node = step.get(key);
      if (node == null) {
        continue;
      }
      for (JsonNode each : node.isArray() ? node : List.of(node)) {
        if (each.has("ref")) {
          involved.add(object(each.get("ref").asText()));
        }
      }
    }
    for (Object each : involved) {
      EObject root = org.eclipse.emf.ecore.util.EcoreUtil.getRootContainer((EObject) each);
      Resource resource = root.eResource();
      if (resource != null && resource.getResourceSet() == resourceSet) {
        continue;
      }
      Notifier notifier = resource != null ? resource : root;
      if (!roots.contains(notifier)) {
        roots.add(notifier);
      }
    }
    return roots;
  }

  private org.eclipse.emf.common.command.Command namedCommand(String name) {
    org.eclipse.emf.common.command.Command command = commands.get(name);
    if (command == null) {
      throw new HarnessError("unknown command " + name);
    }
    return command;
  }

  private String commandName(org.eclipse.emf.common.command.Command command) {
    return command == null ? null : commandNames.getOrDefault(command, "?");
  }

  /** A command of EMF.Edit, built with the constructor its kind names. */
  private org.eclipse.emf.common.command.Command command(JsonNode step) {
    String kind = step.get("kind").asText();
    if (kind.equals("compound")) {
      org.eclipse.emf.common.command.CompoundCommand compound = new org.eclipse.emf.common.command.CompoundCommand();
      for (JsonNode name : step.get("commands")) {
        compound.append(namedCommand(name.asText()));
      }
      return compound;
    }
    if (kind.equals("delete")) {
      List<Object> deleted = new ArrayList<>();
      for (JsonNode name : step.get("values")) {
        deleted.add(object(name.get("ref").asText()));
      }
      return new org.eclipse.emf.edit.command.DeleteCommand(domain(), deleted);
    }
    org.eclipse.emf.edit.domain.EditingDomain domain = domain();
    EObject target = target(step);
    EStructuralFeature feature = feature(target, step);
    boolean indexed = step.has("index");
    int index = indexed ? step.get("index").asInt() : org.eclipse.emf.edit.command.CommandParameter.NO_INDEX;
    return switch (kind) {
      case "set" -> indexed
          ? new org.eclipse.emf.edit.command.SetCommand(domain, target, feature, decodeValue(step, feature), index)
          : new org.eclipse.emf.edit.command.SetCommand(domain, target, feature, decodeValue(step, feature));
      case "add" -> new org.eclipse.emf.edit.command.AddCommand(domain, target, feature, decodeAll(step.get("values"), feature), index);
      case "remove" -> new org.eclipse.emf.edit.command.RemoveCommand(domain, target, feature, decodeAll(step.get("values"), feature));
      case "move" -> new org.eclipse.emf.edit.command.MoveCommand(domain, target, feature, decode(step.get("value"), feature), index);
      case "replace" -> new org.eclipse.emf.edit.command.ReplaceCommand(
          domain, target, feature, decode(step.get("value"), feature), decodeAll(step.get("values"), feature));
      default -> throw new HarnessError("unknown command kind " + kind);
    };
  }

  /** A set command's value: a list for a many-valued feature, "unset" for SetCommand.UNSET_VALUE. */
  private Object decodeValue(JsonNode step, EStructuralFeature feature) {
    if (step.has("unset") && step.get("unset").asBoolean()) {
      return org.eclipse.emf.edit.command.SetCommand.UNSET_VALUE;
    }
    if (feature.isMany() && !step.has("index")) {
      return decodeAll(step.get("values"), feature);
    }
    return decode(step.get("value"), feature);
  }

  private EObject target(JsonNode step) {
    return object(step.get("target").asText());
  }

  private EObject object(String name) {
    EObject object = objects.get(name);
    if (object == null) {
      throw new HarnessError("unknown object " + name);
    }
    return object;
  }

  private static EStructuralFeature feature(EObject target, JsonNode step) {
    String name = step.get("feature").asText();
    EStructuralFeature feature = target.eClass().getEStructuralFeature(name);
    if (feature == null) {
      throw new HarnessError("unknown feature " + name);
    }
    return feature;
  }

  @SuppressWarnings("unchecked")
  private static EList<Object> list(EObject target, EStructuralFeature feature) {
    return (EList<Object>) target.eGet(feature);
  }

  // ---------------------------------------------------------------------------------------------
  // Values

  private Object decode(JsonNode value, EStructuralFeature feature) {
    if (value == null || value.isNull()) {
      return null;
    }
    if (value.isArray()) {
      return decodeAll(value, feature);
    }
    if (value.isObject() && value.has("entry")) {
      // An entry for a feature map: { "entry": feature name, "value": value }.
      String name = value.get("entry").asText();
      EStructuralFeature of = MIXED.containsKey(name) ? MIXED.get(name) : feature.getEContainingClass().getEStructuralFeature(name);
      if (of == null) {
        throw new HarnessError("no feature " + name + " for an entry");
      }
      return org.eclipse.emf.ecore.util.FeatureMapUtil.createEntry(of, decode(value.get("value"), of));
    }
    if (value.isObject() && value.has("ref")) {
      return object(value.get("ref").asText());
    }
    if (value.isObject() && value.has("uri")) {
      return metamodelObject(value.get("uri").asText());
    }
    if (value.isObject() && value.has("date")) {
      return new java.util.Date(value.get("date").asLong());
    }
    if (value.isObject() && value.has("bytes")) {
      return java.util.HexFormat.of().parseHex(value.get("bytes").asText());
    }
    EDataType type = ((EAttribute) feature).getEAttributeType();
    return EcoreUtil.createFromString(type, value.asText());
  }

  private List<Object> decodeAll(JsonNode values, EStructuralFeature feature) {
    List<Object> result = new ArrayList<>();
    values.forEach(v -> result.add(decode(v, feature)));
    return result;
  }

  private static final java.util.Map<String, EStructuralFeature> MIXED =
      java.util.Map.of(
          "#text", org.eclipse.emf.ecore.xml.type.XMLTypePackage.Literals.XML_TYPE_DOCUMENT_ROOT__TEXT,
          "#comment", org.eclipse.emf.ecore.xml.type.XMLTypePackage.Literals.XML_TYPE_DOCUMENT_ROOT__COMMENT,
          "#cdata", org.eclipse.emf.ecore.xml.type.XMLTypePackage.Literals.XML_TYPE_DOCUMENT_ROOT__CDATA);

  private static String entryName(EStructuralFeature feature) {
    return MIXED.entrySet().stream()
        .filter(each -> each.getValue() == feature)
        .map(java.util.Map.Entry::getKey)
        .findFirst()
        .orElse(feature.getName());
  }

  /**
   * A validation result: severity, source, code, the data it is about, and its children. Its
   * message is left out: Java EMF's messages name objects by their Java identities.
   */
  private JsonNode encodeDiagnostic(org.eclipse.emf.common.util.Diagnostic diagnostic) {
    ObjectNode node = mapper.createObjectNode();
    node.put("severity", switch (diagnostic.getSeverity()) {
      case org.eclipse.emf.common.util.Diagnostic.OK -> "ok";
      case org.eclipse.emf.common.util.Diagnostic.INFO -> "info";
      case org.eclipse.emf.common.util.Diagnostic.WARNING -> "warning";
      case org.eclipse.emf.common.util.Diagnostic.ERROR -> "error";
      default -> "cancel";
    });
    node.put("source", diagnostic.getSource());
    node.put("code", diagnostic.getCode());
    ArrayNode data = node.putArray("data");
    for (Object datum : diagnostic.getData()) {
      data.add(datum instanceof org.eclipse.emf.common.util.Diagnostic
          ? mapper.createObjectNode().put("diagnostic", "nested")
          : encode(datum));
    }
    ArrayNode children = node.putArray("children");
    diagnostic.getChildren().forEach(child -> children.add(encodeDiagnostic(child)));
    return node;
  }

  private JsonNode encode(Object value) {
    if (value == null) {
      return mapper.nullNode();
    }
    if (value instanceof Resource resource) {
      return encodeResource(resource);
    }
    if (value instanceof Adapter adapter) {
      ObjectNode ref = mapper.createObjectNode();
      ref.put("adapter", adapterNames.get(adapter));
      return ref;
    }
    if (value instanceof org.eclipse.emf.ecore.util.FeatureMap.Entry entry) {
      // An entry of a feature map: the feature it is for and the value. Text, comments and CDATA
      // of mixed content are entries for features of Java EMF's XML type package, named "#text",
      // "#comment" and "#cdata" here. A list change to a feature map holds entries that are
      // objects of the change model too, so this comes before objects.
      ObjectNode node = mapper.createObjectNode();
      node.put("entry", entryName(entry.getEStructuralFeature()));
      node.set("value", encode(entry.getValue()));
      return node;
    }
    if (value instanceof EObject object) {
      ObjectNode ref = mapper.createObjectNode();
      String name = names.get(object);
      if (name != null) {
        ref.put("ref", name);
      } else if (EcoreUtil.getRootContainer(object) instanceof EPackage pkg
          && pkg.getNsURI() != null
          && pkg.eResource() != null) {
        ref.put("uri", pkg.getNsURI() + "#" + pkg.eResource().getURIFragment(object));
      } else if (object instanceof EStructuralFeature feature) {
        ref.put("feature", feature.getName());
      } else {
        ref.put("unnamed", object.eClass().getName());
        if (object.eIsProxy()) {
          ref.put("proxy", ((InternalEObject) object).eProxyURI().toString());
        }
      }
      return ref;
    }
    if (value instanceof Resource.Diagnostic diagnostic) {
      // A diagnostic's text holds object identities; its kind is what can be compared.
      // A document that could not be read at all is "IO", whichever class Java EMF wraps it in.
      String kind =
          diagnostic instanceof Throwable thrown && thrown.getCause() instanceof java.io.IOException
              ? "IO"
              : diagnostic.getClass().getSimpleName().replaceAll("Exception$", "");
      return mapper.createObjectNode().put("diagnostic", kind);
    }
    if (value instanceof RuntimeException thrown) {
      // An exception carried as data, as a validation diagnostic carries the one a check threw:
      // its text holds object identities, so only its kind is recorded, as for a step's error.
      return mapper.createObjectNode().put("error", errorKind(thrown));
    }
    if (value instanceof Collection<?> collection) {
      ArrayNode array = mapper.createArrayNode();
      collection.forEach(e -> array.add(encode(e)));
      return array;
    }
    if (value instanceof int[] ints) {
      ArrayNode array = mapper.createArrayNode();
      for (int i : ints) {
        array.add(i);
      }
      return array;
    }
    if (value instanceof String s) {
      return mapper.getNodeFactory().textNode(s);
    }
    if (value instanceof Boolean b) {
      return mapper.getNodeFactory().booleanNode(b);
    }
    if (value instanceof Integer || value instanceof Short || value instanceof Byte) {
      return mapper.getNodeFactory().numberNode(((Number) value).intValue());
    }
    if (value instanceof Double || value instanceof Float) {
      double number = ((Number) value).doubleValue();
      // JSON has no NaN or infinities; those are written as text.
      return Double.isFinite(number)
          ? mapper.getNodeFactory().numberNode(number)
          : mapper.getNodeFactory().textNode(String.valueOf(number));
    }
    if (value instanceof java.util.Date date) {
      return mapper.createObjectNode().put("date", date.getTime());
    }
    if (value instanceof byte[] bytes) {
      return mapper.createObjectNode().put("bytes", java.util.HexFormat.of().formatHex(bytes));
    }
    if (value instanceof Enumerator e) {
      return mapper.getNodeFactory().textNode(e.getLiteral());
    }
    return mapper.getNodeFactory().textNode(String.valueOf(value));
  }

  // ---------------------------------------------------------------------------------------------
  // Notifications and final state

  /** Records what a named content adapter receives, after it has updated its targets. */
  private final class ContentRecorder extends EContentAdapter {
    private final Recorder recorder;

    ContentRecorder(String name, List<String> observe, boolean withIndex) {
      recorder = new Recorder(name, observe, withIndex);
    }

    @Override
    public void notifyChanged(Notification n) {
      super.notifyChanged(n);
      recorder.notifyChanged(n);
    }
  }

  /** A change description, part by part: what applying it would do. */
  private JsonNode encodeChange(org.eclipse.emf.ecore.change.ChangeDescription change) {
    ObjectNode node = mapper.createObjectNode();
    ArrayNode objectChanges = node.putArray("objectChanges");
    change
        .getObjectChanges()
        .forEach(
            entry -> {
              ObjectNode each = objectChanges.addObject();
              each.set("object", encode(entry.getKey()));
              ArrayNode features = each.putArray("featureChanges");
              entry.getValue().forEach(featureChange -> features.add(encodeFeatureChange(featureChange)));
            });
    node.set("objectsToAttach", encode(change.getObjectsToAttach()));
    node.set("objectsToDetach", encode(change.getObjectsToDetach()));
    ArrayNode resourceChanges = node.putArray("resourceChanges");
    change
        .getResourceChanges()
        .forEach(
            resourceChange -> {
              ObjectNode each = resourceChanges.addObject();
              each.set("resource", encodeResource(resourceChange.getResource()));
              each.put("resourceURI", resourceChange.getResourceURI());
              each.set("value", encode(resourceChange.getValue()));
              ArrayNode list = each.putArray("listChanges");
              resourceChange.getListChanges().forEach(listChange -> list.add(encodeListChange(listChange)));
            });
    return node;
  }

  private JsonNode encodeFeatureChange(org.eclipse.emf.ecore.change.FeatureChange change) {
    ObjectNode node = mapper.createObjectNode();
    node.put("feature", change.getFeatureName());
    node.put("set", change.isSet());
    node.put("dataValue", change.getDataValue());
    node.set("referenceValue", encode(change.getReferenceValue()));
    node.set("value", encode(change.getValue()));
    ArrayNode list = node.putArray("listChanges");
    change.getListChanges().forEach(listChange -> list.add(encodeListChange(listChange)));
    return node;
  }

  private JsonNode encodeListChange(org.eclipse.emf.ecore.change.ListChange change) {
    ObjectNode node = mapper.createObjectNode();
    node.put("kind", change.getKind().getName());
    node.put("index", change.getIndex());
    node.put("moveToIndex", change.getMoveToIndex());
    ArrayNode data = node.putArray("dataValues");
    change.getDataValues().forEach(data::add);
    node.set("referenceValues", encode(change.getReferenceValues()));
    node.set("values", encode(change.getValues()));
    return node;
  }

  /** Serves every {@code mem:} URI from the documents the scenario stored. */
  private final class StoreHandler extends org.eclipse.emf.ecore.resource.impl.URIHandlerImpl {
    @Override
    public boolean canHandle(URI uri) {
      return "mem".equals(uri.scheme());
    }

    @Override
    public java.io.InputStream createInputStream(URI uri, Map<?, ?> options) throws java.io.IOException {
      byte[] document = stored.get(uri.toString());
      if (document == null) {
        throw new java.io.FileNotFoundException(uri.toString());
      }
      return new java.io.ByteArrayInputStream(document);
    }

    @Override
    public boolean exists(URI uri, Map<?, ?> options) {
      return stored.containsKey(uri.toString());
    }
  }

  /** Names a resource that demand loading adds to the resource set, and records what it notifies. */
  private final class DemandNamer extends AdapterImpl {
    @Override
    public void notifyChanged(Notification n) {
      if (n.getEventType() == Notification.ADD
          && n.getNewValue() instanceof Resource resource
          && resource.getURI() != null
          && !resourceNames.containsKey(resource)) {
        String name = demandNames.get(resource.getURI().toString());
        if (name != null) {
          resources.put(name, resource);
          resourceNames.put(resource, name);
          resource.eAdapters().add(new Recorder());
        }
      }
    }
  }

  private final class Recorder extends AdapterImpl {
    /** Null for the recorder every named object gets; otherwise the adapter's name in the scenario. */
    private final String name;

    /** Named objects whose container this adapter reads while each notification is delivered. */
    private final List<String> observe;

    /** Whether each observed entry also carries the object's index in its containing list. */
    private final boolean withIndex;

    Recorder() {
      this(null, List.of(), false);
    }

    Recorder(String name, List<String> observe, boolean withIndex) {
      this.name = name;
      this.observe = observe;
      this.withIndex = withIndex;
    }

    @Override
    public void notifyChanged(Notification n) {
      ObjectNode node = mapper.createObjectNode();
      if (name != null) {
        node.put("adapter", name);
      }
      node.set("notifier", encode(n.getNotifier()));
      node.put("eventType", eventType(n.getEventType()));
      if (n.getNotifier() instanceof Resource) {
        node.putNull("feature");
        node.put("featureID", n.getFeatureID(Resource.class));
      } else {
        EStructuralFeature feature = (EStructuralFeature) n.getFeature();
        node.put("feature", feature == null ? null : feature.getName());
        node.put(
            "featureID",
            feature == null ? -1 : ((EObject) n.getNotifier()).eClass().getFeatureID(feature));
      }
      node.set("oldValue", encode(n.getOldValue()));
      node.set("newValue", encode(n.getNewValue()));
      node.put("position", n.getPosition());
      node.put("wasSet", n.wasSet());
      node.put("touch", n.isTouch());
      if (!observe.isEmpty()) {
        // What a listener sees during delivery: each observed object's container, as the container step reports it.
        ObjectNode observed = node.putObject("observed");
        for (String o : observe) {
          ObjectNode entry = containerOf(object(o));
          if (withIndex) {
            entry.set("index", indexInContainer(object(o)));
          }
          observed.set(o, entry);
        }
      }
      notifications.add(node);
    }
  }

  /**
   * Where {@code target} is in its containing feature's list: its index, -1 if the list does not hold it, or null if
   * it has no container or the feature holds one value.
   */
  private JsonNode indexInContainer(EObject target) {
    EObject container = target.eContainer();
    EStructuralFeature feature = target.eContainingFeature();
    if (container == null || feature == null || !feature.isMany()) {
      return mapper.nullNode();
    }
    return mapper.getNodeFactory().numberNode(((List<?>) container.eGet(feature)).indexOf(target));
  }

  /** An object's container and containing feature, as {@code { "container", "feature" }}. */
  private ObjectNode containerOf(EObject target) {
    ObjectNode result = mapper.createObjectNode();
    result.set("container", encode(target.eContainer()));
    EStructuralFeature containing = target.eContainingFeature();
    result.set(
        "feature",
        containing == null
            ? mapper.nullNode()
            : mapper.getNodeFactory().textNode(containing.getName()));
    return result;
  }

  private static String eventType(int type) {
    return switch (type) {
      case Notification.SET -> "SET";
      case Notification.UNSET -> "UNSET";
      case Notification.ADD -> "ADD";
      case Notification.REMOVE -> "REMOVE";
      case Notification.ADD_MANY -> "ADD_MANY";
      case Notification.REMOVE_MANY -> "REMOVE_MANY";
      case Notification.MOVE -> "MOVE";
      case Notification.REMOVING_ADAPTER -> "REMOVING_ADAPTER";
      case Notification.RESOLVE -> "RESOLVE";
      default -> "EVENT_" + type;
    };
  }

  /** Maps Java exceptions to the neutral error kinds the suite compares. */
  /** An operation as "Class.name(Type, Type)". */
  private static String operationLabel(EOperation operation) {
    StringBuilder label = new StringBuilder();
    label.append(operation.getEContainingClass() == null ? "?" : operation.getEContainingClass().getName());
    label.append('.').append(operation.getName()).append('(');
    for (int i = 0; i < operation.getEParameters().size(); i++) {
      EClassifier type = operation.getEParameters().get(i).getEType();
      label.append(i == 0 ? "" : ", ").append(type == null ? "?" : type.getName());
    }
    return label.append(')').toString();
  }

  /** An argument of an invocation, as the Java type its parameter takes. */
  private Object argument(JsonNode value, EClassifier type) {
    if (value == null || value.isNull()) {
      return null;
    }
    if (value.isObject() && value.has("ref")) {
      return object(value.get("ref").asText());
    }
    if (value.isObject() && value.has("uri")) {
      return metamodelObject(value.get("uri").asText());
    }
    if (value.isObject() && value.has("resource")) {
      return resources.get(value.get("resource").asText());
    }
    if (value.isBoolean()) {
      return value.asBoolean();
    }
    if (value.isNumber()) {
      Class<?> wanted = type == null ? null : type.getInstanceClass();
      if (wanted == double.class || wanted == Double.class) {
        return value.asDouble();
      }
      if (wanted == long.class || wanted == Long.class) {
        return value.asLong();
      }
      return value.isIntegralNumber() ? (Object) value.asInt() : (Object) value.asDouble();
    }
    return value.asText();
  }

  /** What an invoked operation threw, wrapped by Java EMF in an InvocationTargetException. */
  private static final class InvocationFailure extends RuntimeException {
    InvocationFailure(Throwable cause) {
      super(cause);
    }
  }

  private static String errorKind(RuntimeException e) {
    if (e instanceof InvocationFailure failure) {
      return "InvocationTarget:"
          + (failure.getCause() instanceof RuntimeException cause ? errorKind(cause) : failure.getCause().getClass().getSimpleName());
    }
    if (e instanceof IndexOutOfBoundsException) {
      return "IndexOutOfBounds";
    }
    if (e instanceof ClassCastException || e instanceof ArrayStoreException) {
      return "WrongType";
    }
    if (e instanceof IllegalArgumentException) {
      return "IllegalArgument";
    }
    if (e instanceof org.eclipse.emf.common.util.WrappedException wrapped
        && wrapped.exception() instanceof java.text.ParseException) {
      // EMF wraps the checked exception of a literal that does not parse.
      return "IllegalArgument";
    }
    if (e instanceof UnsupportedOperationException) {
      return "Unsupported";
    }
    if (e instanceof IllegalStateException) {
      return "IllegalState";
    }
    return "Other:" + e.getClass().getSimpleName();
  }

  private ObjectNode finalState() {
    ObjectNode result = mapper.createObjectNode();
    objects.forEach(
        (name, object) -> {
          ObjectNode node = result.putObject(name);
          node.put("eClass", object.eClass().getName());
          // An object that a command took out of the model is held by the change description that
          // command recorded, which can put it back: Java EMF's description contains it, Sapwood's
          // only refers to it (ADR 0021). Held by nothing else, it counts as having no container.
          boolean heldByCommand =
              object.eContainer() instanceof org.eclipse.emf.ecore.change.ChangeDescription description
                  && !changes.containsValue(description);
          if (object.eContainer() == null || heldByCommand) {
            node.putNull("container");
          } else {
            ObjectNode container = node.putObject("container");
            container.set("ref", encode(object.eContainer()).get("ref"));
            container.put("feature", object.eContainingFeature().getName());
          }
          if (object.eIsProxy()) {
            node.put("proxy", standIn(((InternalEObject) object).eProxyURI().toString()));
          }
          ObjectNode features = node.putObject("features");
          for (EStructuralFeature feature : object.eClass().getEAllStructuralFeatures()) {
            if (object.eIsSet(feature)) {
              features.set(feature.getName(), encode(raw(object, feature)));
            }
          }
        });
    return result;
  }
}
