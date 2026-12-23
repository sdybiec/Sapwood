import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import type { StepContext } from "../../core/test/conformance/runner.js";
import { isFeatureMapEntry, type EObject, type Resource, type ResourceSet } from "@emf-sapwood/core";
import {
  ChangeDescription,
  ChangeRecorder,
  loadChangeDescription,
  saveChangeDescription,
  type FeatureChange,
  type ListChange,
} from "../src/index.js";

// The scenarios marked `"requires": "change"` run here, on the core's conformance runner, with
// the steps this package brings. Recorders and descriptions are kept per scenario run, by name.
function recorder(context: StepContext, name: unknown): ChangeRecorder {
  return context.state.get(`recorder ${name as string}`) as ChangeRecorder;
}

function change(context: StepContext, name: unknown): ChangeDescription {
  return context.state.get(`change ${name as string}`) as ChangeDescription;
}

function listChange(change: ListChange, reference: boolean, encode: (value: unknown) => unknown): unknown {
  const values = change.values.map(encode);
  return {
    kind: change.kind,
    index: change.index,
    moveToIndex: change.moveToIndex,
    dataValues: reference || change.values.some(isFeatureMapEntry) ? [] : values,
    referenceValues: reference ? values : [],
    values,
  };
}

function featureChange(change: FeatureChange, encode: (value: unknown) => unknown): unknown {
  return {
    feature: change.featureName,
    set: change.set,
    dataValue: change.dataValue,
    referenceValue: encode(change.referenceValue),
    value: encode(change.value),
    listChanges: change.listChanges.map((each) => listChange(each, change.feature.isReference, encode)),
  };
}

function describe(description: ChangeDescription, context: StepContext): unknown {
  const encode = (value: unknown): unknown => context.encode(value);
  return {
    objectChanges: [...description.objectChanges].map(([object, featureChanges]) => ({
      object: encode(object),
      featureChanges: featureChanges.map((each) => featureChange(each, encode)),
    })),
    objectsToAttach: description.objectsToAttach.map(encode),
    objectsToDetach: description.objectsToDetach.map(encode),
    resourceChanges: description.resourceChanges.map((change) => ({
      resource: { resource: context.resourceName(change.resource) },
      resourceURI: change.resourceURI,
      value: change.value.map(encode),
      listChanges: change.listChanges.map((each) => listChange(each, true, encode)),
    })),
  };
}

defineConformanceTests("change", {
  beginRecording: (step, context) => {
    const roots: (Resource | EObject | ResourceSet)[] = [
      ...((step["resources"] as string[] | undefined) ?? []).map((name) => context.resource(name)),
      ...((step["objects"] as string[] | undefined) ?? []).map((name) => context.object(name)),
    ];
    const started = new ChangeRecorder();
    started.beginRecording(roots.length > 0 ? roots : [context.resourceSet]);
    context.state.set(`recorder ${step["as"] as string}`, started);
    return undefined;
  },
  isRecording: (step, context) => recorder(context, step["recorder"]).isRecording,
  summarize: (step, context) => describe(recorder(context, step["recorder"]).summarize(), context),
  endRecording: (step, context) => {
    const description = recorder(context, step["recorder"]).endRecording() as ChangeDescription;
    context.state.set(`change ${step["as"] as string}`, description);
    return describe(description, context);
  },
  saveChange: (step, context) => saveChangeDescription(change(context, step["change"]), step["uri"] as string),
  loadChange: (step, context) => {
    const document = saveChangeDescription(change(context, step["from"]), step["uri"] as string);
    const loaded = loadChangeDescription(document, step["uri"] as string, context.resourceSet);
    context.state.set(`change ${step["as"] as string}`, loaded);
    return undefined;
  },
  describeChange: (step, context) => describe(change(context, step["change"]), context),
  applyChange: (step, context) => {
    change(context, step["change"]).apply();
    return describe(change(context, step["change"]), context);
  },
  applyAndReverse: (step, context) => {
    change(context, step["change"]).applyAndReverse();
    return describe(change(context, step["change"]), context);
  },
});
