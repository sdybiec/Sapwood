package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.Map;
import java.util.TimeZone;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcoreFactory;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emfcloud.jackson.resource.JsonResource;
import org.junit.jupiter.api.Test;

/** The Sapwood Protocol writes dates in UTC, whatever the zone the JVM runs in. */
class UtcDatesTest {

  @Test
  void datesOnTheWireAreUtc() throws Exception {
    TimeZone before = TimeZone.getDefault();
    TimeZone.setDefault(TimeZone.getTimeZone("Europe/Berlin"));
    try {
      EPackage pkg = EcoreFactory.eINSTANCE.createEPackage();
      pkg.setName("d");
      pkg.setNsURI("http://sapwood.example/utc-test");
      EClass event = EcoreFactory.eINSTANCE.createEClass();
      event.setName("Event");
      EAttribute at = EcoreFactory.eINSTANCE.createEAttribute();
      at.setName("at");
      at.setEType(EcorePackage.Literals.EDATE);
      event.getEStructuralFeatures().add(at);
      pkg.getEClassifiers().add(event);

      ResourceSet set = new ResourceSetImpl();
      set.getPackageRegistry().put(pkg.getNsURI(), pkg);
      // emfjson finds classes through a resource at the package's namespace URI, as the Workspace does.
      org.eclipse.emf.ecore.resource.Resource metamodel =
          new org.eclipse.emf.ecore.resource.impl.ResourceImpl(URI.createURI(pkg.getNsURI()));
      metamodel.getContents().add(pkg);
      set.getResources().add(metamodel);
      JsonResource resource = new JsonResource(URI.createURI("mem:/e.json"), ChangeFormat.idMapper());
      set.getResources().add(resource);
      EObject object = EcoreUtil.create(event);
      object.eSet(at, new Date(0));
      resource.getContents().add(object);

      ByteArrayOutputStream out = new ByteArrayOutputStream();
      resource.save(out, Map.of());
      String json = out.toString(StandardCharsets.UTF_8);
      // emfjson writes a date as a local time without an offset; the protocol's zone is UTC.
      assertTrue(json.contains("\"at\":\"1970-01-01T00:00:00\""), json);

      JsonResource read = new JsonResource(URI.createURI("mem:/f.json"), ChangeFormat.idMapper());
      set.getResources().add(read);
      read.load(new java.io.ByteArrayInputStream(out.toByteArray()), Map.of());
      assertEquals(new Date(0), read.getContents().get(0).eGet(at));
    } finally {
      TimeZone.setDefault(before);
    }
  }
}
