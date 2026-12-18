// Generated from conformance/metamodels/genmodel.ecore, the GenModel metamodel, by
// test/genmodel.test.ts (run it with SAPWOOD_REGENERATE=1 to write it again). Do not edit.

import type { JsonValue } from "@emf-sapwood/core";

/** The GenModel metamodel as emfjson (read from a 62049-character .ecore file). */
export const GENMODEL_METAMODEL: JsonValue = {
  "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EPackage",
  "name": "genmodel",
  "nsURI": "http://www.eclipse.org/emf/2002/GenModel",
  "nsPrefix": "genmodel",
  "eClassifiers": [
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenModel",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "copyrightText",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "modelDirectory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "//Path"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "creationCommands",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "creationIcons",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "creationSubmenus",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editDirectory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "//Path"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editorDirectory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "//Path"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "modelPluginID",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "templateDirectory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "runtimeJar",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "foreignModel",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "dynamicTemplates",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "redirection",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "forceOverwrite",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "nonExternalizedStringTag",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "modelName",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "modelPluginClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editPluginClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editorPluginClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "updateClasspath",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "generateSchema",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "nonNLSMarkers",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "false"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "staticPackages",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "modelPluginVariables",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "rootExtendsInterface",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "org.eclipse.emf.ecore.EObject"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "rootExtendsClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "org.eclipse.emf.ecore.impl.EObjectImpl"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "rootImplementsInterface",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressEMFTypes",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressEMFMetaData",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressEMFModelTags",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressInterfaces",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "featureMapWrapperInterface",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "featureMapWrapperInternalInterface",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "featureMapWrapperClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "runtimeCompatibility",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "richClientPlatform",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "volatile": true,
          "transient": true,
          "derived": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "reflectiveDelegation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "volatile": true,
          "derived": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "codeFormatting",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "commentFormatting",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "testsDirectory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "//Path"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "testSuiteClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "booleanFlagsField",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "booleanFlagsReservedBits",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EInt"
          },
          "defaultValueLiteral": "-1"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "importerID",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "bundleManifest",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "featureDelegation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenDelegationKind"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "containmentProxies",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "minimalReflectiveMethods",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressContainment",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressNotification",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "arrayAccessors",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressUnsettable",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "The default value must be always equals to JMerger.DEFAULT_FACADE_HELPER_CLASS."
              }
            }
          ],
          "name": "facadeHelperClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "org.eclipse.emf.codegen.merge.java.facade.ast.ASTFacadeHelper"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "complianceLevel",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenJDKLevel"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "suppressGenModelAnnotations",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "copyrightFields",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "binaryCompatibleReflectiveMethods",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "publicConstructors",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "templatePluginVariables",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "providerRootExtendsClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editPluginID",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editPluginVariables",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editorPluginID",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "editorPluginVariables",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "testsPluginID",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "testsPluginVariables",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "optimizedHasChildren",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "tableProviders",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "colorProviders",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "fontProviders",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "runtimeVersion",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenRuntimeVersion"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "language",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "packedEnums",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genPackages",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenPackage"
          },
          "containment": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenPackage/genModel"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "usedGenPackages",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenPackage"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "interfaceNamePattern",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "classNamePattern",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "operationReflection",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "false"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "richAjaxPlatform",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "volatile": true,
          "transient": true,
          "derived": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "runtimePlatform",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenRuntimePlatform"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "importOrganizing",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "pluginKey",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "decoration",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenDecoration"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "styleProviders",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "cleanup",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "oSGiCompatible",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "eclipsePlatformVersion",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenEclipsePlatformVersion"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "modelDocumentation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "autoResizeProperties",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "autoExpandProperties",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EInt"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "findAction",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "expandAllAction",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "collapseAllAction",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "revertAction",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.19"
              }
            }
          ],
          "name": "codeStyle",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenCodeStyle"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.33"
              }
            }
          ],
          "name": "oSGiStyle",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenOSGiStyle"
          }
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenPackage",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "prefix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "basePackage",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "resource",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenResourceKind"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "disposableProviderFactory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "adapterFactory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "loadInitialization",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "interfacePackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": ""
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "metaDataPackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": ""
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "classPackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "impl"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "utilityPackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "util"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "providerPackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "provider"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "presentationPackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "presentation"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "testsPackageSuffix",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "tests"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "generateExampleClass",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "literalsInterface",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "dataTypeConverters",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "multipleEditorPages",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "generateModelWizard",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "extensibleProviderFactory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "childCreationExtenders",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "contentTypeIdentifier",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "fileExtensions",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecorePackage",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EPackage"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genModel",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenModel"
          },
          "transient": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenModel/genPackages"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genEnums",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenEnum"
          },
          "containment": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genDataTypes",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenDataType"
          },
          "containment": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genClasses",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenClass"
          },
          "containment": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "nestedGenPackages",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenPackage"
          },
          "containment": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genClassifiers",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenClassifier"
          },
          "changeable": false,
          "volatile": true,
          "transient": true,
          "resolveProxies": false,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenClassifier/genPackage"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "publicationLocation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "documentation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.15"
              }
            }
          ],
          "name": "loadInitializationFileExtension",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "defaultValueLiteral": "ecore"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "Whether this package's implementation class should directly initialize its entirely family containment tree.\n@since 2.31",
                "propertyDescription": "Whether this package's implementation class should directly initialize its entirely family containment tree"
              }
            }
          ],
          "name": "familyTreeInitialization",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenClass",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenClassifier"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "provider",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenProviderKind"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "image",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "dynamic",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreClass",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EClass"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genFeatures",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenFeature"
          },
          "containment": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenFeature/genClass"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genOperations",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenOperation"
          },
          "containment": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenOperation/genClass"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "labelFeature",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenFeature"
          }
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenFeature",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenTypedElement"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "property",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
            "$ref": "//GenPropertyKind"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "notify",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "children",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "createChild",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "propertyCategory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "propertyFilterFlags",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "propertyDescription",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "propertyMultiLine",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "propertySortChoices",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genClass",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenClass"
          },
          "transient": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenClass/genFeatures"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreFeature",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EStructuralFeature"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "suppressedGetVisibility",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "suppressedSetVisibility",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "suppressedIsSetVisibility",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "suppressedUnsetVisibility",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedGetVisibility": "true",
                "suppressedSetVisibility": "true",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "get",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "propertyEditorFactory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "//PropertyEditorFactory"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenBase",
      "abstract": true,
      "eOperations": [
        {
          "name": "getGenAnnotation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenAnnotation"
          },
          "eParameters": [
            {
              "name": "source",
              "eType": {
                "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
                "$ref": "Ecore#//EString"
              }
            }
          ]
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genAnnotations",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenAnnotation"
          },
          "containment": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenAnnotation/genBase"
          }
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "eAnnotations": [
        {
          "source": "http://www.eclipse.org/emf/2002/Ecore",
          "details": {
            "constraints": "NoEcoreDataType"
          }
        }
      ],
      "name": "GenEnum",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenDataType"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "typeSafeEnumCompatible",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "defaultValueLiteral": "true"
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreEnum",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EEnum"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genEnumLiterals",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenEnumLiteral"
          },
          "containment": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenEnumLiteral/genEnum"
          }
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenEnumLiteral",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genEnum",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenEnum"
          },
          "transient": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenEnum/genEnumLiterals"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreEnumLiteral",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EEnumLiteral"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "documentation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenClassifier",
      "abstract": true,
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genPackage",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenPackage"
          },
          "changeable": false,
          "volatile": true,
          "transient": true,
          "resolveProxies": false,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenPackage/genClassifiers"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genTypeParameters",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenTypeParameter"
          },
          "containment": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "documentation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenDataType",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenClassifier"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreDataType",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EDataType"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedGetVisibility": "true",
                "suppressedSetVisibility": "true",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "create",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedGetVisibility": "true",
                "suppressedSetVisibility": "true",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "convert",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "propertyEditorFactory",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "//PropertyEditorFactory"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenOperation",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenTypedElement"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genClass",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenClass"
          },
          "transient": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenClass/genOperations"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreOperation",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EOperation"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genParameters",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenParameter"
          },
          "containment": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenParameter/genOperation"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genTypeParameters",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenTypeParameter"
          },
          "containment": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "suppressedVisibility",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EBoolean"
          },
          "unsettable": true
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedGetVisibility": "true",
                "suppressedSetVisibility": "true",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "body",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenParameter",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenTypedElement"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genOperation",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenOperation"
          },
          "transient": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenOperation/genParameters"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreParameter",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EParameter"
          }
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenProviderKind",
      "eLiterals": [
        {
          "name": "Singleton"
        },
        {
          "name": "Stateful",
          "value": 1
        },
        {
          "name": "None",
          "value": 2
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenPropertyKind",
      "eLiterals": [
        {
          "name": "Editable"
        },
        {
          "name": "Readonly",
          "value": 1
        },
        {
          "name": "None",
          "value": 2
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenResourceKind",
      "eLiterals": [
        {
          "name": "None"
        },
        {
          "name": "Basic",
          "value": 1
        },
        {
          "name": "XMI",
          "value": 2
        },
        {
          "name": "XML",
          "value": 3
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenTypedElement",
      "abstract": true,
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "documentation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenDelegationKind",
      "eLiterals": [
        {
          "name": "None"
        },
        {
          "name": "Reflective",
          "value": 1
        },
        {
          "name": "Virtual",
          "value": 2
        },
        {
          "name": "Dynamic",
          "value": 3
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenAnnotation",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "name": "source",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "details",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EStringToStringMapEntry"
          },
          "containment": true,
          "resolveProxies": false
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "genBase",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "//GenBase"
          },
          "transient": true,
          "eOpposite": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
            "$ref": "//GenBase/genAnnotations"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "references",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EObject"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "contents",
          "upperBound": -1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//EObject"
          },
          "containment": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenJDKLevel",
      "eLiterals": [
        {
          "name": "JDK14",
          "literal": "1.4"
        },
        {
          "name": "JDK50",
          "value": 1,
          "literal": "5.0"
        },
        {
          "name": "JDK60",
          "value": 2,
          "literal": "6.0"
        },
        {
          "name": "JDK70",
          "value": 3,
          "literal": "7.0"
        },
        {
          "name": "JDK80",
          "value": 4,
          "literal": "8.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "JDK90",
          "value": 5,
          "literal": "9.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "JDK100",
          "value": 6,
          "literal": "10.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.16"
              }
            }
          ],
          "name": "JDK110",
          "value": 7,
          "literal": "11.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.17"
              }
            }
          ],
          "name": "JDK120",
          "value": 8,
          "literal": "12.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.19"
              }
            }
          ],
          "name": "JDK130",
          "value": 9,
          "literal": "13.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.21"
              }
            }
          ],
          "name": "JDK140",
          "value": 10,
          "literal": "14.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.22"
              }
            }
          ],
          "name": "JDK150",
          "value": 11,
          "literal": "15.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.24"
              }
            }
          ],
          "name": "JDK160",
          "value": 12,
          "literal": "16.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.25"
              }
            }
          ],
          "name": "JDK170",
          "value": 13,
          "literal": "17.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.27"
              }
            }
          ],
          "name": "JDK180",
          "value": 14,
          "literal": "18.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.30"
              }
            }
          ],
          "name": "JDK190",
          "value": 15,
          "literal": "19.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.32"
              }
            }
          ],
          "name": "JDK200",
          "value": 16,
          "literal": "20.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.34"
              }
            }
          ],
          "name": "JDK210",
          "value": 17,
          "literal": "21.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.36"
              }
            }
          ],
          "name": "JDK220",
          "value": 18,
          "literal": "22.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.38"
              }
            }
          ],
          "name": "JDK230",
          "value": 19,
          "literal": "23.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.41"
              }
            }
          ],
          "name": "JDK240",
          "value": 20,
          "literal": "24.0"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.42"
              }
            }
          ],
          "name": "JDK250",
          "value": 21,
          "literal": "25.0"
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
      "name": "GenTypeParameter",
      "eSuperTypes": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
          "$ref": "//GenBase"
        }
      ],
      "eStructuralFeatures": [
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EReference",
          "name": "ecoreTypeParameter",
          "lowerBound": 1,
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EClass",
            "$ref": "Ecore#//ETypeParameter"
          }
        },
        {
          "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EAttribute",
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14",
                "suppressedIsSetVisibility": "true",
                "suppressedUnsetVisibility": "true"
              }
            }
          ],
          "name": "documentation",
          "eType": {
            "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
            "$ref": "Ecore#//EString"
          },
          "unsettable": true
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenRuntimeVersion",
      "eLiterals": [
        {
          "name": "EMF22",
          "literal": "2.2"
        },
        {
          "name": "EMF23",
          "value": 1,
          "literal": "2.3"
        },
        {
          "name": "EMF24",
          "value": 2,
          "literal": "2.4"
        },
        {
          "name": "EMF25",
          "value": 3,
          "literal": "2.5"
        },
        {
          "name": "EMF26",
          "value": 4,
          "literal": "2.6"
        },
        {
          "name": "EMF27",
          "value": 5,
          "literal": "2.7"
        },
        {
          "name": "EMF28",
          "value": 6,
          "literal": "2.8"
        },
        {
          "name": "EMF29",
          "value": 7,
          "literal": "2.9"
        },
        {
          "name": "EMF210",
          "value": 8,
          "literal": "2.10"
        },
        {
          "name": "EMF211",
          "value": 9,
          "literal": "2.11"
        },
        {
          "name": "EMF212",
          "value": 10,
          "literal": "2.12"
        },
        {
          "name": "EMF213",
          "value": 11,
          "literal": "2.13"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.14"
              }
            }
          ],
          "name": "EMF214",
          "value": 12,
          "literal": "2.14"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.16"
              }
            }
          ],
          "name": "EMF215",
          "value": 13,
          "literal": "2.15"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.16"
              }
            }
          ],
          "name": "EMF216",
          "value": 14,
          "literal": "2.16"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.17"
              }
            }
          ],
          "name": "EMF217",
          "value": 15,
          "literal": "2.17"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.18"
              }
            }
          ],
          "name": "EMF218",
          "value": 16,
          "literal": "2.18"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.19"
              }
            }
          ],
          "name": "EMF219",
          "value": 17,
          "literal": "2.19"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.20"
              }
            }
          ],
          "name": "EMF220",
          "value": 18,
          "literal": "2.20"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.21"
              }
            }
          ],
          "name": "EMF221",
          "value": 19,
          "literal": "2.21"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.22"
              }
            }
          ],
          "name": "EMF222",
          "value": 20,
          "literal": "2.22"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.23"
              }
            }
          ],
          "name": "EMF223",
          "value": 21,
          "literal": "2.23"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.24"
              }
            }
          ],
          "name": "EMF224",
          "value": 22,
          "literal": "2.24"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.25"
              }
            }
          ],
          "name": "EMF225",
          "value": 23,
          "literal": "2.25"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.26"
              }
            }
          ],
          "name": "EMF226",
          "value": 24,
          "literal": "2.26"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.27"
              }
            }
          ],
          "name": "EMF227",
          "value": 25,
          "literal": "2.27"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.28"
              }
            }
          ],
          "name": "EMF228",
          "value": 26,
          "literal": "2.28"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.29"
              }
            }
          ],
          "name": "EMF229",
          "value": 27,
          "literal": "2.29"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.30"
              }
            }
          ],
          "name": "EMF230",
          "value": 28,
          "literal": "2.30"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.31"
              }
            }
          ],
          "name": "EMF231",
          "value": 29,
          "literal": "2.31"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.32"
              }
            }
          ],
          "name": "EMF232",
          "value": 30,
          "literal": "2.32"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.33"
              }
            }
          ],
          "name": "EMF233",
          "value": 31,
          "literal": "2.33"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.34"
              }
            }
          ],
          "name": "EMF234",
          "value": 32,
          "literal": "2.34"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.35"
              }
            }
          ],
          "name": "EMF235",
          "value": 33,
          "literal": "2.35"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.36"
              }
            }
          ],
          "name": "EMF236",
          "value": 34,
          "literal": "2.36"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.37"
              }
            }
          ],
          "name": "EMF237",
          "value": 35,
          "literal": "2.37"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.38"
              }
            }
          ],
          "name": "EMF238",
          "value": 36,
          "literal": "2.38"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.39"
              }
            }
          ],
          "name": "EMF239",
          "value": 37,
          "literal": "2.39"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.40"
              }
            }
          ],
          "name": "EMF240",
          "value": 38,
          "literal": "2.40"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.41"
              }
            }
          ],
          "name": "EMF241",
          "value": 39,
          "literal": "2.41"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.42"
              }
            }
          ],
          "name": "EMF242",
          "value": 40,
          "literal": "2.42"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.43"
              }
            }
          ],
          "name": "EMF243",
          "value": 41,
          "literal": "2.43"
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenRuntimePlatform",
      "eLiterals": [
        {
          "name": "IDE"
        },
        {
          "name": "RCP",
          "value": 1
        },
        {
          "name": "RAP",
          "value": 2
        },
        {
          "name": "GWT",
          "value": 3
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "name": "GenDecoration",
      "eLiterals": [
        {
          "name": "None"
        },
        {
          "name": "Manual",
          "value": 1
        },
        {
          "name": "Live",
          "value": 2
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "eAnnotations": [
        {
          "source": "http://www.eclipse.org/emf/2002/GenModel",
          "details": {
            "documentation": "@since 2.14"
          }
        }
      ],
      "name": "GenEclipsePlatformVersion",
      "eLiterals": [
        {
          "name": "Juno"
        },
        {
          "name": "Kepler",
          "value": 1
        },
        {
          "name": "Luna",
          "value": 2
        },
        {
          "name": "Mars",
          "value": 3
        },
        {
          "name": "Neon",
          "value": 4
        },
        {
          "name": "Oxygen",
          "value": 5
        },
        {
          "name": "Photon",
          "value": 6
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.16"
              }
            }
          ],
          "name": "Eclipse_2018_09",
          "value": 7,
          "literal": "2018-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.16"
              }
            }
          ],
          "name": "Eclipse_2018_12",
          "value": 8,
          "literal": "2018-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.17"
              }
            }
          ],
          "name": "Eclipse_2019_03",
          "value": 9,
          "literal": "2019-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.18"
              }
            }
          ],
          "name": "Eclipse_2019_06",
          "value": 10,
          "literal": "2019-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.19"
              }
            }
          ],
          "name": "Eclipse_2019_09",
          "value": 11,
          "literal": "2019-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.20"
              }
            }
          ],
          "name": "Eclipse_2019_12",
          "value": 12,
          "literal": "2019-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.21"
              }
            }
          ],
          "name": "Eclipse_2020_03",
          "value": 13,
          "literal": "2020-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.22"
              }
            }
          ],
          "name": "Eclipse_2020_06",
          "value": 14,
          "literal": "2020-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.23"
              }
            }
          ],
          "name": "Eclipse_2020_09",
          "value": 15,
          "literal": "2020-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.24"
              }
            }
          ],
          "name": "Eclipse_2020_12",
          "value": 16,
          "literal": "2020-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.25"
              }
            }
          ],
          "name": "Eclipse_2021_03",
          "value": 17,
          "literal": "2021-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.26"
              }
            }
          ],
          "name": "Eclipse_2021_06",
          "value": 18,
          "literal": "2021-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.27"
              }
            }
          ],
          "name": "Eclipse_2021_09",
          "value": 19,
          "literal": "2021-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.28"
              }
            }
          ],
          "name": "Eclipse_2021_12",
          "value": 20,
          "literal": "2021-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.29"
              }
            }
          ],
          "name": "Eclipse_2022_03",
          "value": 21,
          "literal": "2022-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.30"
              }
            }
          ],
          "name": "Eclipse_2022_06",
          "value": 22,
          "literal": "2022-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.31"
              }
            }
          ],
          "name": "Eclipse_2022_09",
          "value": 23,
          "literal": "2022-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.32"
              }
            }
          ],
          "name": "Eclipse_2022_12",
          "value": 24,
          "literal": "2022-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.33"
              }
            }
          ],
          "name": "Eclipse_2023_03",
          "value": 25,
          "literal": "2023-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.34"
              }
            }
          ],
          "name": "Eclipse_2023_06",
          "value": 26,
          "literal": "2023-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.35"
              }
            }
          ],
          "name": "Eclipse_2023_09",
          "value": 27,
          "literal": "2023-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.36"
              }
            }
          ],
          "name": "Eclipse_2023_12",
          "value": 28,
          "literal": "2023-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.37"
              }
            }
          ],
          "name": "Eclipse_2024_03",
          "value": 29,
          "literal": "2024-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.38"
              }
            }
          ],
          "name": "Eclipse_2024_06",
          "value": 30,
          "literal": "2024-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.39"
              }
            }
          ],
          "name": "Eclipse_2024_09",
          "value": 31,
          "literal": "2024-09"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.40"
              }
            }
          ],
          "name": "Eclipse_2024_12",
          "value": 32,
          "literal": "2024-12"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.41"
              }
            }
          ],
          "name": "Eclipse_2025_03",
          "value": 33,
          "literal": "2025-03"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.42"
              }
            }
          ],
          "name": "Eclipse_2025_06",
          "value": 34,
          "literal": "2025-06"
        },
        {
          "eAnnotations": [
            {
              "source": "http://www.eclipse.org/emf/2002/GenModel",
              "details": {
                "documentation": "@since 2.43"
              }
            }
          ],
          "name": "Eclipse_2025_09",
          "value": 35,
          "literal": "2025-09"
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
      "eAnnotations": [
        {
          "source": "http://www.eclipse.org/emf/2002/Ecore",
          "details": {
            "constraints": "WellFormedPath"
          }
        },
        {
          "source": "http://www.eclipse.org/emf/2002/GenModel",
          "details": {
            "documentation": "@since 2.14"
          }
        }
      ],
      "name": "Path",
      "instanceClassName": "java.lang.String"
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EDataType",
      "eAnnotations": [
        {
          "source": "http://www.eclipse.org/emf/2002/GenModel",
          "details": {
            "documentation": "@since 2.14"
          }
        }
      ],
      "name": "PropertyEditorFactory",
      "instanceClassName": "java.lang.String"
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "eAnnotations": [
        {
          "source": "http://www.eclipse.org/emf/2002/GenModel",
          "details": {
            "documentation": "@since 2.19"
          }
        }
      ],
      "name": "GenCodeStyle",
      "eLiterals": [
        {
          "name": "UnnecessaryElse"
        },
        {
          "name": "SwitchMissingDefaultCase",
          "value": 1
        },
        {
          "name": "UnnecessaryAssignmentBeforeReturn",
          "value": 2
        },
        {
          "name": "UnnecessaryDeprecatedMethod",
          "value": 3
        }
      ]
    },
    {
      "eClass": "http://www.eclipse.org/emf/2002/Ecore#//EEnum",
      "eAnnotations": [
        {
          "source": "http://www.eclipse.org/emf/2002/GenModel",
          "details": {
            "documentation": "@since 2.33"
          }
        }
      ],
      "name": "GenOSGiStyle",
      "eLiterals": [
        {
          "name": "ProvideCapabilityGeneratedPackage"
        }
      ]
    }
  ]
};
