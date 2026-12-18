// @emf-sapwood/jsonforms: JSON Forms over Sapwood models (ADR 0061). It writes the JSON Schema and
// UI schema JSON Forms renders a form from, gives an object's values as form data, and applies a
// form's changes back to the model, as one undoable command with an editing domain. It does not
// depend on JSON Forms itself, so it works with its React, Angular and Vue renderers alike.
export { formFeatures, formKind, jsonSchema, uiSchema, type FormKind, type JsonSchema, type JsonSchemaOptions, type UISchemaElement } from "./schema.js";
export { applyFormData, formData, type ApplyFormDataOptions, type FormData, type FormValue } from "./data.js";
