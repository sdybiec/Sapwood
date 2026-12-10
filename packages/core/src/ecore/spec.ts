/** A package described as data, used to bootstrap Ecore itself. */
export interface PackageSpec {
  readonly name: string;
  readonly nsURI: string;
  readonly nsPrefix: string;
  readonly classifiers: readonly ClassifierSpec[];
}

export type ClassifierSpec = ClassSpec | DataTypeSpec;

export interface ClassSpec {
  readonly kind: "class";
  readonly name: string;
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
  readonly instanceClassName?: string;
  readonly serializable?: boolean;
}

export interface TypedSpec {
  readonly name: string;
  /** The classifier's name within the same package; absent when the type is generic. */
  readonly type?: string;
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
