// The Ecore metamodel as data. Generated once from the conformance suite's recorded dump of
// Java EMF's Ecore package (conformance/traces/bootstrap/ecore-package.json), then maintained
// as source; the bootstrap scenarios check it. See docs/decisions/0002.

import type { PackageSpec } from "./spec.js";

export const ECORE_SPEC: PackageSpec = {
  name: "ecore",
  nsURI: "http://www.eclipse.org/emf/2002/Ecore",
  nsPrefix: "ecore",
  classifiers: [
    {
      kind: "class", name: "EAttribute",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "ConsistentTransient"]] }], superTypes: ["EStructuralFeature"],
      features: [
        { kind: "attribute", name: "iD", type: "EBoolean" },
        { kind: "reference", name: "eAttributeType", type: "EDataType", lowerBound: 1, changeable: false, volatile: true, transient: true, derived: true },
      ],
    },
    {
      kind: "class", name: "EAnnotation",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "WellFormed WellFormedSourceURI"]] }], superTypes: ["EModelElement"],
      features: [
        { kind: "attribute", name: "source", type: "EString" },
        { kind: "reference", name: "details", type: "EStringToStringMapEntry", upperBound: -1, containment: true, resolveProxies: false },
        { kind: "reference", name: "eModelElement", type: "EModelElement", transient: true, resolveProxies: false, opposite: "eAnnotations" },
        { kind: "reference", name: "contents", type: "EObject", upperBound: -1, containment: true, resolveProxies: false },
        { kind: "reference", name: "references", type: "EObject", upperBound: -1 },
      ],
    },
    {
      kind: "class", name: "EClass",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "InterfaceIsAbstract AtMostOneID UniqueFeatureNames UniqueOperationSignatures NoCircularSuperTypes WellFormedMapEntryClass ConsistentSuperTypes DisjointFeatureAndOperationSignatures"]] }], superTypes: ["EClassifier"],
      features: [
        { kind: "attribute", name: "abstract", type: "EBoolean" },
        { kind: "attribute", name: "interface", type: "EBoolean" },
        { kind: "reference", name: "eSuperTypes", type: "EClass", upperBound: -1, unsettable: true },
        { kind: "reference", name: "eOperations", type: "EOperation", upperBound: -1, containment: true, resolveProxies: false, opposite: "eContainingClass" },
        { kind: "reference", name: "eAllAttributes", type: "EAttribute", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eAllReferences", type: "EReference", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eReferences", type: "EReference", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eAttributes", type: "EAttribute", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eAllContainments", type: "EReference", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eAllOperations", type: "EOperation", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eAllStructuralFeatures", type: "EStructuralFeature", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eAllSuperTypes", type: "EClass", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eIDAttribute", type: "EAttribute", changeable: false, volatile: true, transient: true, derived: true, resolveProxies: false },
        { kind: "reference", name: "eStructuralFeatures", type: "EStructuralFeature", upperBound: -1, containment: true, resolveProxies: false, opposite: "eContainingClass" },
        { kind: "reference", name: "eGenericSuperTypes", type: "EGenericType", upperBound: -1, unsettable: true, containment: true, resolveProxies: false },
        { kind: "reference", name: "eAllGenericSuperTypes", type: "EGenericType", upperBound: -1, changeable: false, volatile: true, transient: true, derived: true },
      ],
      operations: [
        { name: "isSuperTypeOf", type: "EBoolean", parameters: [{ name: "someClass", type: "EClass" }] },
        { name: "getFeatureCount", type: "EInt" },
        { name: "getEStructuralFeature", type: "EStructuralFeature", parameters: [{ name: "featureID", type: "EInt" }] },
        { name: "getFeatureID", type: "EInt", parameters: [{ name: "feature", type: "EStructuralFeature" }] },
        { name: "getEStructuralFeature", type: "EStructuralFeature", parameters: [{ name: "featureName", type: "EString" }] },
        { name: "getOperationCount", type: "EInt" },
        { name: "getEOperation", type: "EOperation", parameters: [{ name: "operationID", type: "EInt" }] },
        { name: "getOperationID", type: "EInt", parameters: [{ name: "operation", type: "EOperation" }] },
        { name: "getOverride", type: "EOperation", parameters: [{ name: "operation", type: "EOperation" }] },
        { name: "getFeatureType", type: "EGenericType", parameters: [{ name: "feature", type: "EStructuralFeature" }] },
      ],
    },
    {
      kind: "class", name: "EClassifier",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "WellFormedInstanceTypeName UniqueTypeParameterNames"]] }], abstract: true, superTypes: ["ENamedElement"],
      features: [
        { kind: "attribute", name: "instanceClassName", type: "EString", volatile: true, unsettable: true },
        { kind: "attribute", name: "instanceClass", genericType: { classifier: "EJavaClass", typeArguments: [{}] }, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "attribute", name: "defaultValue", type: "EJavaObject", changeable: false, volatile: true, transient: true, derived: true },
        { kind: "attribute", name: "instanceTypeName", type: "EString", volatile: true, unsettable: true },
        { kind: "reference", name: "ePackage", type: "EPackage", changeable: false, transient: true, opposite: "eClassifiers" },
        { kind: "reference", name: "eTypeParameters", type: "ETypeParameter", upperBound: -1, containment: true },
      ],
      operations: [
        { name: "isInstance", type: "EBoolean", parameters: [{ name: "object", type: "EJavaObject" }] },
        { name: "getClassifierID", type: "EInt" },
      ],
    },
    {
      kind: "class", name: "EDataType", superTypes: ["EClassifier"],
      features: [
        { kind: "attribute", name: "serializable", type: "EBoolean", defaultValueLiteral: "true" },
      ],
    },
    {
      kind: "class", name: "EEnum",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "UniqueEnumeratorNames UniqueEnumeratorLiterals"]] }], superTypes: ["EDataType"],
      features: [
        { kind: "reference", name: "eLiterals", type: "EEnumLiteral", upperBound: -1, containment: true, resolveProxies: false, opposite: "eEnum" },
      ],
      operations: [
        { name: "getEEnumLiteral", type: "EEnumLiteral", parameters: [{ name: "name", type: "EString" }] },
        { name: "getEEnumLiteral", type: "EEnumLiteral", parameters: [{ name: "value", type: "EInt" }] },
        { name: "getEEnumLiteralByLiteral", type: "EEnumLiteral", parameters: [{ name: "literal", type: "EString" }] },
      ],
    },
    {
      kind: "class", name: "EEnumLiteral", superTypes: ["ENamedElement"],
      features: [
        { kind: "attribute", name: "value", type: "EInt" },
        { kind: "attribute", name: "instance", type: "EEnumerator", transient: true },
        { kind: "attribute", name: "literal", type: "EString" },
        { kind: "reference", name: "eEnum", type: "EEnum", changeable: false, transient: true, resolveProxies: false, opposite: "eLiterals" },
      ],
    },
    {
      kind: "class", name: "EFactory", superTypes: ["EModelElement"],
      features: [
        { kind: "reference", name: "ePackage", type: "EPackage", lowerBound: 1, transient: true, resolveProxies: false, opposite: "eFactoryInstance" },
      ],
      operations: [
        { name: "create", type: "EObject", parameters: [{ name: "eClass", type: "EClass" }] },
        { name: "createFromString", type: "EJavaObject", parameters: [{ name: "eDataType", type: "EDataType" }, { name: "literalValue", type: "EString" }] },
        { name: "convertToString", type: "EString", parameters: [{ name: "eDataType", type: "EDataType" }, { name: "instanceValue", type: "EJavaObject" }] },
      ],
    },
    {
      kind: "class", name: "EModelElement", abstract: true,
      features: [
        { kind: "reference", name: "eAnnotations", type: "EAnnotation", upperBound: -1, containment: true, resolveProxies: false, opposite: "eModelElement" },
      ],
      operations: [
        { name: "getEAnnotation", type: "EAnnotation", parameters: [{ name: "source", type: "EString" }] },
      ],
    },
    {
      kind: "class", name: "ENamedElement",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "WellFormedName"]] }], abstract: true, superTypes: ["EModelElement"],
      features: [
        { kind: "attribute", name: "name", type: "EString" },
      ],
    },
    {
      kind: "class", name: "EObject",
      features: [
      ],
      operations: [
        { name: "eClass", type: "EClass" },
        { name: "eIsProxy", type: "EBoolean" },
        { name: "eResource", type: "EResource" },
        { name: "eContainer", type: "EObject" },
        { name: "eContainingFeature", type: "EStructuralFeature" },
        { name: "eContainmentFeature", type: "EReference" },
        { name: "eContents", genericType: { classifier: "EEList", typeArguments: [{ classifier: "EObject" }] } },
        { name: "eAllContents", genericType: { classifier: "ETreeIterator", typeArguments: [{ classifier: "EObject" }] } },
        { name: "eCrossReferences", genericType: { classifier: "EEList", typeArguments: [{ classifier: "EObject" }] } },
        { name: "eGet", type: "EJavaObject", parameters: [{ name: "feature", type: "EStructuralFeature" }] },
        { name: "eGet", type: "EJavaObject", parameters: [{ name: "feature", type: "EStructuralFeature" }, { name: "resolve", type: "EBoolean" }] },
        { name: "eSet", parameters: [{ name: "feature", type: "EStructuralFeature" }, { name: "newValue", type: "EJavaObject" }] },
        { name: "eIsSet", type: "EBoolean", parameters: [{ name: "feature", type: "EStructuralFeature" }] },
        { name: "eUnset", parameters: [{ name: "feature", type: "EStructuralFeature" }] },
        { name: "eInvoke", type: "EJavaObject", parameters: [{ name: "operation", type: "EOperation" }, { name: "arguments", genericType: { classifier: "EEList", typeArguments: [{}] } }], exceptions: ["EInvocationTargetException"] },
      ],
    },
    {
      kind: "class", name: "EOperation",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "UniqueParameterNames UniqueTypeParameterNames NoRepeatingVoid"]] }], superTypes: ["ETypedElement"],
      features: [
        { kind: "reference", name: "eContainingClass", type: "EClass", changeable: false, transient: true, resolveProxies: false, opposite: "eOperations" },
        { kind: "reference", name: "eTypeParameters", type: "ETypeParameter", upperBound: -1, containment: true },
        { kind: "reference", name: "eParameters", type: "EParameter", upperBound: -1, containment: true, resolveProxies: false, opposite: "eOperation" },
        { kind: "reference", name: "eExceptions", type: "EClassifier", upperBound: -1, unsettable: true },
        { kind: "reference", name: "eGenericExceptions", type: "EGenericType", upperBound: -1, unsettable: true, containment: true, resolveProxies: false },
      ],
      operations: [
        { name: "getOperationID", type: "EInt" },
        { name: "isOverrideOf", type: "EBoolean", parameters: [{ name: "someOperation", type: "EOperation" }] },
      ],
    },
    {
      kind: "class", name: "EPackage",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "WellFormedNsURI WellFormedNsPrefix UniqueSubpackageNames UniqueClassifierNames UniqueNsURIs"]] }], superTypes: ["ENamedElement"],
      features: [
        { kind: "attribute", name: "nsURI", type: "EString" },
        { kind: "attribute", name: "nsPrefix", type: "EString" },
        { kind: "reference", name: "eFactoryInstance", type: "EFactory", lowerBound: 1, transient: true, resolveProxies: false, opposite: "ePackage" },
        { kind: "reference", name: "eClassifiers", type: "EClassifier", upperBound: -1, containment: true, opposite: "ePackage" },
        { kind: "reference", name: "eSubpackages", type: "EPackage", upperBound: -1, containment: true, opposite: "eSuperPackage" },
        { kind: "reference", name: "eSuperPackage", type: "EPackage", changeable: false, transient: true, opposite: "eSubpackages" },
      ],
      operations: [
        { name: "getEClassifier", type: "EClassifier", parameters: [{ name: "name", type: "EString" }] },
      ],
    },
    {
      kind: "class", name: "EParameter", superTypes: ["ETypedElement"],
      features: [
        { kind: "reference", name: "eOperation", type: "EOperation", changeable: false, transient: true, resolveProxies: false, opposite: "eParameters" },
      ],
    },
    {
      kind: "class", name: "EReference",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "ConsistentOpposite SingleContainer ConsistentKeys ConsistentUnique ConsistentContainer"]] }], superTypes: ["EStructuralFeature"],
      features: [
        { kind: "attribute", name: "containment", type: "EBoolean" },
        { kind: "attribute", name: "container", type: "EBoolean", changeable: false, volatile: true, transient: true, derived: true },
        { kind: "attribute", name: "resolveProxies", type: "EBoolean", defaultValueLiteral: "true" },
        { kind: "reference", name: "eOpposite", type: "EReference" },
        { kind: "reference", name: "eReferenceType", type: "EClass", lowerBound: 1, changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eKeys", type: "EAttribute", upperBound: -1 },
      ],
    },
    {
      kind: "class", name: "EStructuralFeature",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "ValidDefaultValueLiteral"]] }], abstract: true, superTypes: ["ETypedElement"],
      features: [
        { kind: "attribute", name: "changeable", type: "EBoolean", defaultValueLiteral: "true" },
        { kind: "attribute", name: "volatile", type: "EBoolean" },
        { kind: "attribute", name: "transient", type: "EBoolean" },
        { kind: "attribute", name: "defaultValueLiteral", type: "EString" },
        { kind: "attribute", name: "defaultValue", type: "EJavaObject", changeable: false, volatile: true, transient: true, derived: true },
        { kind: "attribute", name: "unsettable", type: "EBoolean" },
        { kind: "attribute", name: "derived", type: "EBoolean" },
        { kind: "reference", name: "eContainingClass", type: "EClass", changeable: false, transient: true, resolveProxies: false, opposite: "eStructuralFeatures" },
      ],
      operations: [
        { name: "getFeatureID", type: "EInt" },
        { name: "getContainerClass", genericType: { classifier: "EJavaClass", typeArguments: [{}] } },
      ],
    },
    {
      kind: "class", name: "ETypedElement",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "ValidLowerBound ValidUpperBound ConsistentBounds ValidType"]] }], abstract: true, superTypes: ["ENamedElement"],
      features: [
        { kind: "attribute", name: "ordered", type: "EBoolean", defaultValueLiteral: "true" },
        { kind: "attribute", name: "unique", type: "EBoolean", defaultValueLiteral: "true" },
        { kind: "attribute", name: "lowerBound", type: "EInt" },
        { kind: "attribute", name: "upperBound", type: "EInt", defaultValueLiteral: "1" },
        { kind: "attribute", name: "many", type: "EBoolean", changeable: false, volatile: true, transient: true, derived: true },
        { kind: "attribute", name: "required", type: "EBoolean", changeable: false, volatile: true, transient: true, derived: true },
        { kind: "reference", name: "eType", type: "EClassifier", volatile: true, unsettable: true },
        { kind: "reference", name: "eGenericType", type: "EGenericType", volatile: true, unsettable: true, containment: true, resolveProxies: false },
      ],
    },
    {
      kind: "class", name: "EStringToStringMapEntry", instanceClassName: "java.util.Map$Entry",
      features: [
        { kind: "attribute", name: "key", type: "EString" },
        { kind: "attribute", name: "value", type: "EString" },
      ],
    },
    {
      kind: "class", name: "EGenericType",
      annotations: [{ source: "http://www.eclipse.org/emf/2002/Ecore", details: [["constraints", "ConsistentType ConsistentBounds ConsistentArguments"]] }],
      features: [
        { kind: "reference", name: "eUpperBound", type: "EGenericType", containment: true, resolveProxies: false },
        { kind: "reference", name: "eTypeArguments", type: "EGenericType", upperBound: -1, containment: true, resolveProxies: false },
        { kind: "reference", name: "eRawType", type: "EClassifier", lowerBound: 1, changeable: false, transient: true, derived: true },
        { kind: "reference", name: "eLowerBound", type: "EGenericType", containment: true, resolveProxies: false },
        { kind: "reference", name: "eTypeParameter", type: "ETypeParameter", resolveProxies: false },
        { kind: "reference", name: "eClassifier", type: "EClassifier" },
      ],
      operations: [
        { name: "isInstance", type: "EBoolean", parameters: [{ name: "object", type: "EJavaObject" }] },
      ],
    },
    {
      kind: "class", name: "ETypeParameter", superTypes: ["ENamedElement"],
      features: [
        { kind: "reference", name: "eBounds", type: "EGenericType", upperBound: -1, containment: true, resolveProxies: false },
      ],
    },
    { kind: "datatype", name: "EBigDecimal", instanceClassName: "java.math.BigDecimal", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#decimal"]] }] },
    { kind: "datatype", name: "EBigInteger", instanceClassName: "java.math.BigInteger", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#integer"]] }] },
    { kind: "datatype", name: "EBoolean", instanceClassName: "boolean", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#boolean"]] }] },
    { kind: "datatype", name: "EBooleanObject", instanceClassName: "java.lang.Boolean", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EBoolean"], ["name", "EBoolean:Object"]] }] },
    { kind: "datatype", name: "EByte", instanceClassName: "byte", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#byte"]] }] },
    { kind: "datatype", name: "EByteArray", instanceClassName: "byte[]", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#hexBinary"]] }] },
    { kind: "datatype", name: "EByteObject", instanceClassName: "java.lang.Byte", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EByte"], ["name", "EByte:Object"]] }] },
    { kind: "datatype", name: "EChar", instanceClassName: "char" },
    { kind: "datatype", name: "ECharacterObject", instanceClassName: "java.lang.Character", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EChar"], ["name", "EChar:Object"]] }] },
    { kind: "datatype", name: "EDate", instanceClassName: "java.util.Date" },
    { kind: "datatype", name: "EDiagnosticChain", instanceClassName: "org.eclipse.emf.common.util.DiagnosticChain", serializable: false },
    { kind: "datatype", name: "EDouble", instanceClassName: "double", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#double"]] }] },
    { kind: "datatype", name: "EDoubleObject", instanceClassName: "java.lang.Double", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EDouble"], ["name", "EDouble:Object"]] }] },
    { kind: "datatype", name: "EEList", instanceClassName: "org.eclipse.emf.common.util.EList", serializable: false, typeParameters: ["E"] },
    { kind: "datatype", name: "EEnumerator", instanceClassName: "org.eclipse.emf.common.util.Enumerator", serializable: false },
    { kind: "datatype", name: "EFeatureMap", instanceClassName: "org.eclipse.emf.ecore.util.FeatureMap", serializable: false },
    { kind: "datatype", name: "EFeatureMapEntry", instanceClassName: "org.eclipse.emf.ecore.util.FeatureMap$Entry", serializable: false },
    { kind: "datatype", name: "EFloat", instanceClassName: "float", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#float"]] }] },
    { kind: "datatype", name: "EFloatObject", instanceClassName: "java.lang.Float", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EFloat"], ["name", "EFloat:Object"]] }] },
    { kind: "datatype", name: "EInt", instanceClassName: "int", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#int"]] }] },
    { kind: "datatype", name: "EIntegerObject", instanceClassName: "java.lang.Integer", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EInt"], ["name", "EInt:Object"]] }] },
    { kind: "datatype", name: "EJavaClass", instanceClassName: "java.lang.Class", typeParameters: ["T"] },
    { kind: "datatype", name: "EJavaObject", instanceClassName: "java.lang.Object" },
    { kind: "datatype", name: "ELong", instanceClassName: "long", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#long"]] }] },
    { kind: "datatype", name: "ELongObject", instanceClassName: "java.lang.Long", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "ELong"], ["name", "ELong:Object"]] }] },
    { kind: "datatype", name: "EMap", instanceClassName: "java.util.Map", serializable: false, typeParameters: ["K", "V"] },
    { kind: "datatype", name: "EResource", instanceClassName: "org.eclipse.emf.ecore.resource.Resource", serializable: false },
    { kind: "datatype", name: "EResourceSet", instanceClassName: "org.eclipse.emf.ecore.resource.ResourceSet", serializable: false },
    { kind: "datatype", name: "EShort", instanceClassName: "short", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#short"]] }] },
    { kind: "datatype", name: "EShortObject", instanceClassName: "java.lang.Short", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "EShort"], ["name", "EShort:Object"]] }] },
    { kind: "datatype", name: "EString", instanceClassName: "java.lang.String", annotations: [{ source: "http:///org/eclipse/emf/ecore/util/ExtendedMetaData", details: [["baseType", "http://www.w3.org/2001/XMLSchema#string"]] }] },
    { kind: "datatype", name: "ETreeIterator", instanceClassName: "org.eclipse.emf.common.util.TreeIterator", serializable: false, typeParameters: ["E"] },
    { kind: "datatype", name: "EInvocationTargetException", instanceClassName: "java.lang.reflect.InvocationTargetException", serializable: false },
  ],
};
