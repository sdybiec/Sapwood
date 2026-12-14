package dev.sapwood.server;

import dev.sapwood.protocol.Evolution;
import java.nio.file.Path;
import java.util.List;
import java.util.function.Function;

/**
 * The Shelf lineage the upgrade tests use: three versions in
 * {@code conformance/metamodels/evolution}, and a migrator for each step. Start the server with
 * {@code --evolution dev.sapwood.server.ShelfEvolution <that directory>} to load it.
 *
 * <ul>
 *   <li>1.0.0 to 1.1.0: {@code Item} gains {@code pages}; a copy by name.
 *   <li>1.1.0 to 2.0.0: {@code Item.title} is renamed {@code label}.
 * </ul>
 */
public final class ShelfEvolution implements Function<Path, Evolution> {
  public static final String V1 = "http://sapwood.dev/Shelf/1.0.0";
  public static final String V1_1 = "http://sapwood.dev/Shelf/1.1.0";
  public static final String V2 = "http://sapwood.dev/Shelf/2.0.0";

  public static final class Step1 extends Evolution.Migrator {
    public Step1() {
      super(V1, V1_1);
    }
  }

  public static final class Step2 extends Evolution.Migrator {
    public Step2() {
      super(V1_1, V2);
    }

    @Override
    protected void declare(Evolution.Copier copier) {
      copier.renameFeature("Item", "title", "label");
    }
  }

  @Override
  public Evolution apply(Path modelDirectory) {
    return Evolution.fromDirectory(modelDirectory, "shelf.ecore", "Shelf", List.of(new Step1(), new Step2()));
  }
}
