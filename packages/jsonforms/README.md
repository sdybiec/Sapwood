# @emf-sapwood/jsonforms

[JSON Forms](https://jsonforms.io) over **Sapwood for TypeScript** models: the JSON Schema and UI schema JSON Forms renders a form from, an object's values as form data, and a form's changes applied back to the model as one undoable command. One model. Every platform.

Status: phase 4. Works with any JSON Forms renderer set (React, Angular, Vue); it does not depend on JSON Forms itself.

```tsx
import { JsonForms } from "@jsonforms/react";
import { vanillaCells, vanillaRenderers } from "@jsonforms/vanilla-renderers";
import { applyFormData, formData, jsonSchema, uiSchema } from "@emf-sapwood/jsonforms";

function BookForm({ book, domain }: { book: EObject; domain: EditingDomain }) {
  return (
    <JsonForms
      schema={jsonSchema(book.eClass())}
      uischema={uiSchema(book.eClass())}
      data={formData(book)}
      renderers={vanillaRenderers}
      cells={vanillaCells}
      onChange={({ data, errors }) => {
        if (errors?.length === 0) applyFormData(book, data, domain);
      }}
    />
  );
}
```

- **`jsonSchema(eClass)`** has one property per attribute and containment reference, in the class's order. Strings, `int`-sized integers, numbers and booleans are JSON values; an enum is one of its literals; `long`, `BigDecimal` and any other data type are their literal text, so they round-trip exactly. Contained objects are nested; a class that contains itself is described once under `definitions`.
- **`uiSchema(eClass)`** lays out one control per property.
- **`formData(object)`** gives the object's values in that shape.
- **`applyFormData(object, data, domain)`** changes what differs, as one command on the domain's command stack, so one Undo takes it back. Without a domain the changes are made directly. A value the model cannot hold throws before anything changes.

Left out of a form: derived and volatile features, non-containment references, containment of an abstract class, and feature maps. See [ADR 0061](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0061-json-forms.md).
