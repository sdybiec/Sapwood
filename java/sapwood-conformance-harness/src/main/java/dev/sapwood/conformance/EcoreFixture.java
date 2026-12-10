package dev.sapwood.conformance;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.xmi.impl.XMIResourceFactoryImpl;
import org.eclipse.emfcloud.jackson.resource.JsonResourceFactory;

/**
 * Turns Java EMF's {@code Ecore.ecore}, the Ecore metamodel as a document, into emfjson: the format
 * the TypeScript core reads in phase 1. The file is read from the EMF jar and written by
 * emfjson-jackson, so the fixture is the oracle's own rendering of it.
 */
final class EcoreFixture {

  private EcoreFixture() {}

  static JsonNode asEmfJson(ObjectMapper mapper) throws IOException {
    ResourceSet resourceSet = new ResourceSetImpl();
    resourceSet.getResourceFactoryRegistry().getExtensionToFactoryMap().put("ecore", new XMIResourceFactoryImpl());
    resourceSet.getResourceFactoryRegistry().getExtensionToFactoryMap().put("json", new JsonResourceFactory());
    Resource ecore = resourceSet.createResource(URI.createURI("mem:/Ecore.ecore"));
    try (InputStream in = EcorePackage.class.getResourceAsStream("/model/Ecore.ecore")) {
      if (in == null) {
        throw new IOException("model/Ecore.ecore is not on the classpath");
      }
      ecore.load(in, null);
    }
    Resource json = resourceSet.createResource(URI.createURI("mem:/Ecore.json"));
    json.getContents().addAll(ecore.getContents());
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    json.save(out, null);
    return mapper.readTree(out.toByteArray());
  }
}
