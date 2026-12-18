/**
 * Sapwood for TypeScript: change recording. A `ChangeRecorder` describes the changes made to a
 * model as a `ChangeDescription`, which can be applied to undo them and reversed to redo them.
 * Shaped like Java EMF's change model and checked against traces recorded on it.
 */
export { ChangeRecorder } from "./recorder.js";
export { ChangeDescription, FeatureChange, ListChange, ResourceChange, type ChangeKind } from "./model.js";
export { Transactions, type TransactionListener } from "./transactions.js";
export {
  CHANGE_NS_URI,
  changePackage,
  loadChangeDescription,
  loadChangeDescriptionWithIds,
  saveChangeDescription,
  type ChangeSaveOptions,
} from "./emfjson.js";
