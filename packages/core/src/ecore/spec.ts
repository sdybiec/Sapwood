/** A package described as data, used to bootstrap Ecore itself. */
export interface PackageSpec {
  readonly name: string;
  readonly nsURI: string;
  readonly nsPrefix: string;
  readonly classifiers: readonly ClassifierSpec[];
}

export type ClassifierSpec = ClassSpec | DataTypeSpec;

/** An annotation: its source and its details as key and value pairs, in order. */
export interface AnnotationSpec {
  readonly source: string;
  readonly details: readonly (readonly [key: string, value: string])[];
}

/** A generic type: a classifier with type arguments. Without a classifier it is the wildcard `?`. */
export interface GenericTypeSpec {
  readonly classifier?: string;
  readonly typeArguments?: readonly GenericTypeSpec[];
}

export interface ClassSpec {
  readonly kind: "class";
  readonly name: string;
  readonly annotations?: readonly AnnotationSpec[];
  readonly abstract?: boolean;
  readonly interface?: boolean;
  readonly instanceClassName?: string;
  readonly superTypes?: readonly string[];
  readonly features: readonly FeatureSpec[];
  readonly operations?: readonly OperationSpec[];
}

export interface DataTypeSpec {
  readonly kind: "datatype";
  readonly name: string;
  readonly annotations?: readonly AnnotationSpec[];
  /** Names of the data type's type parameters. */
  readonly typeParameters?: readonly string[];
  readonly instanceClassName?: string;
  readonly serializable?: boolean;
}

export interface TypedSpec {
  readonly name: string;
  /** The classifier's name within the same package; absent when `genericType` gives the type. */
  readonly type?: string;
  /** The type when it has type arguments; its classifier is then also the element's `eType`. */
  readonly genericType?: GenericTypeSpec;
  readonly lowerBound?: number;
  readonly upperBound?: number;
  readonly ordered?: boolean;
  readonly unique?: boolean;
}

export interface FeatureSpec extends TypedSpec {
  readonly kind: "attribute" | "reference";
  readonly changeable?: boolean;
  readonly volatile?: boolean;
  readonly transient?: boolean;
  readonly derived?: boolean;
  readonly unsettable?: boolean;
  readonly containment?: boolean;
  readonly resolveProxies?: boolean;
  readonly iD?: boolean;
  readonly defaultValueLiteral?: string;
  /** The opposite feature's name in this feature's type. */
  readonly opposite?: string;
}

export interface OperationSpec extends TypedSpec {
  readonly parameters?: readonly TypedSpec[];
  readonly exceptions?: readonly string[];
}
