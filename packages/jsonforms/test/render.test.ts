import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { JsonForms } from "@jsonforms/react";
import { vanillaCells, vanillaRenderers } from "@jsonforms/vanilla-renderers";
import { create, ResourceSet, type EList, type EObject } from "@emf-sapwood/core";
import { EditingDomain } from "@emf-sapwood/edit";
import { applyFormData, formData, jsonSchema, uiSchema, type FormData } from "../src/index.js";
import { libraryPackage } from "./library.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("a JSON Forms form over a Sapwood object", () => {
  it("renders the object's values and applies an edit as one undoable command", async () => {
    const lib = libraryPackage();
    const book = create(lib.book);
    book.eSet("title", "Dune");
    book.eSet("pages", 412);
    const set = new ResourceSet();
    set.createResource("mem:/book.json").contents.add(book);
    const domain = new EditingDomain(set);
    const changes: { data: FormData; errors: number }[] = [];

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root?.render(
        createElement(JsonForms, {
          schema: jsonSchema(lib.book) as never,
          uischema: uiSchema(lib.book) as never,
          data: formData(book),
          renderers: vanillaRenderers,
          cells: vanillaCells,
          onChange: ({ data, errors }) => changes.push({ data: data as FormData, errors: errors?.length ?? 0 }),
        }),
      ),
    );
    const inputs = Array.from(container.querySelectorAll("input"));
    const title = inputs.find((input) => input.value === "Dune") as HTMLInputElement;
    expect(title).toBeDefined();
    expect(inputs.some((input) => input.value === "412")).toBe(true);

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set as (v: string) => void;
    await act(async () => {
      setValue.call(title, "Dune Messiah");
      title.dispatchEvent(new Event("input", { bubbles: true }));
      // JSON Forms reports changes from an effect, after its own short debounce.
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    const last = changes.at(-1);
    expect(last?.errors).toBe(0);
    expect(last?.data.title).toBe("Dune Messiah");

    expect(applyFormData(book, last?.data as FormData, domain)).toBe(true);
    expect(book.eGet("title")).toBe("Dune Messiah");
    expect(book.eGet("pages")).toBe(412);
    expect((book.eGet("tags") as EList<string>).size).toBe(0);
    expect((book.eGet("parts") as EList<EObject>).size).toBe(0);
    domain.commandStack.undo();
    expect(book.eGet("title")).toBe("Dune");
  });
});
