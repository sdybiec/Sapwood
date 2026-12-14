package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.junit.jupiter.api.Test;

class EvolutionTest {
  static final Path MODELS = Path.of("../../conformance/metamodels/evolution");
  static final String V1 = "http://sapwood.dev/Shelf/1.0.0";
  static final String V1_1 = "http://sapwood.dev/Shelf/1.1.0";
  static final String V2 = "http://sapwood.dev/Shelf/2.0.0";

  static final class Step1 extends Evolution.Migrator {
    Step1() {
      super(V1, V1_1);
    }
  }

  static final class Step2 extends Evolution.Migrator {
    Step2() {
      super(V1_1, V2);
    }

    @Override
    protected void declare(Evolution.Copier copier) {
      copier.renameFeature("Item", "title", "label");
    }
  }

  static Evolution shelf() {
    return Evolution.fromDirectory(MODELS, "shelf.ecore", "Shelf", List.of(new Step1(), new Step2()));
  }

  @Test
  @SuppressWarnings("unchecked")
  void upgradesAcrossTwoStepsKeepingIds() throws Exception {
    Evolution evolution = shelf();
    assertEquals(List.of(V1, V1_1, V2), evolution.packages().stream().map(EPackage::getNsURI).toList());
    assertEquals(V2, evolution.latest());
    assertTrue(evolution.compare(V1, V2) < 0);

    EPackage v1 = evolution.packages().get(0);
    EClass shelfClass = (EClass) v1.getEClassifier("Shelf");
    EClass itemClass = (EClass) v1.getEClassifier("Item");
    EObject shelf = EcoreUtil.create(shelfClass);
    shelf.eSet(shelfClass.getEStructuralFeature("name"), "Fiction");
    EObject item = EcoreUtil.create(itemClass);
    item.eSet(itemClass.getEStructuralFeature("title"), "Emma");
    ((EList<EObject>) shelf.eGet(shelfClass.getEStructuralFeature("items"))).add(item);
    Map<EObject, String> ids = new LinkedHashMap<>();
    ids.put(shelf, "s1");
    ids.put(item, "i1");

    Evolution.Upgraded upgraded = evolution.upgrade(shelf, ids, V2);
    EObject root = upgraded.root();
    assertEquals(V2, root.eClass().getEPackage().getNsURI());
    assertEquals("Fiction", root.eGet(root.eClass().getEStructuralFeature("name")));
    EObject upgradedItem = ((EList<EObject>) root.eGet(root.eClass().getEStructuralFeature("items"))).get(0);
    assertEquals("Emma", upgradedItem.eGet(upgradedItem.eClass().getEStructuralFeature("label")));
    assertEquals("s1", upgraded.ids().get(root));
    assertEquals("i1", upgraded.ids().get(upgradedItem));
    assertEquals(
        List.of(new Evolution.Step(V1, V1_1), new Evolution.Step(V1_1, V2)), upgraded.report().steps());
    // The input is left as it was.
    assertSame(v1, shelf.eClass().getEPackage());
    assertEquals("Emma", item.eGet(itemClass.getEStructuralFeature("title")));
  }

  @Test
  void refusesToDowngrade() {
    Evolution evolution = shelf();
    EObject shelf = EcoreUtil.create((EClass) evolution.packages().get(2).getEClassifier("Shelf"));
    assertThrows(IllegalArgumentException.class, () -> evolution.upgrade(shelf, Map.of(), V1));
  }

  static final class LossyStep2 extends Evolution.Migrator {
    LossyStep2() {
      super(V1_1, V2);
    }
  }

  @Test
  void reportsWhatTheMigratorsCouldNotCarry() throws Exception {
    // Without the rename, title has no counterpart in 2.0.0.
    Evolution evolution = Evolution.fromDirectory(MODELS, "shelf.ecore", "Shelf", List.of(new Step1(), new LossyStep2()));
    EPackage v1 = evolution.packages().get(0);
    EClass itemClass = (EClass) v1.getEClassifier("Item");
    EObject item = EcoreUtil.create(itemClass);
    item.eSet(itemClass.getEStructuralFeature("title"), "Emma");
    Evolution.Upgraded upgraded = evolution.upgrade(item, Map.of(item, "i1"), V2);
    List<Evolution.Problem> problems = upgraded.report().problems();
    assertTrue(!problems.isEmpty(), "no problem reported");
    assertTrue(problems.stream().anyMatch(p -> p.message().contains("title")), problems.toString());
  }
}
