# 0019 · Mixed content in feature maps

Date: 2026-12-11 · Status: accepted

## Context

ADR 0018 covered feature maps whose members name them as their group. Metamodels made from XML Schemas have a second kind: a class of mixed content, where text stands between the elements and its order matters. Such a class has a feature map named `:mixed`, its element features belong to that map, and the map also holds the text, comments and CDATA sections as entries of three features that belong to no class of the model.

What Java EMF does was recorded first, on a new metamodel, `mixed.ecore`: `featuremaps/mixed-content` and `mixed-changes` for the object model, `xmi/save-mixed` and `xmi/load-mixed` for XMI.

## Decision

- **Which classes.** A class holds mixed content when its own extended metadata says kind `mixed` and it has a feature map whose extended metadata says kind `elementWildcard` and name `:mixed`. `EClass.eMixedFeature` is that map. As recorded, the kind is the class's own: a class without it stores the same features on their own, and so does a subclass of a mixed class that does not repeat it.
- **Which features belong to the map.** Those whose extended metadata says kind `element` and that name no group. Other features of the class (attributes, and features without extended metadata) are stored on their own.
- **Text, comments and CDATA.** `MixedContent.text`, `MixedContent.comment` and `MixedContent.cDATA` are the features of their entries; `createTextEntry`, `createCommentEntry` and `createCDATAEntry` make the entries. Java EMF takes the features from its XML type package. Here they stand alone, frozen, with the properties recorded there (the `mixedFeatures` step): upper bound -2, not many-valued, derived, transient and volatile. They belong to no class, so a notification about one has feature ID -1. Their type on Java EMF is the XML type package's `String`; here it is `EString`, and the recording leaves the type out.
- **Notifications as recorded.** A map takes any number of entries of each of the three, at any position, and the same text twice. Among what the recordings fixed:
  - adding one is a `SET` of its feature from null to the value, with `wasSet` false, then the map's `ADD`;
  - removing one is a `SET` from the value to null, then the map's `REMOVE`;
  - replacing one by another of the same feature is a `SET` from the old value to the new, a touch when they are equal;
  - a move through the map reports the feature as a many-valued one does, with the positions among that feature's entries, when they changed;
  - in a batch the three count as one feature: adding several reports one `SET`, of the first one's feature, to the last one's value; removing several, or clearing the map, reports one `SET` of the first one's feature from the first one's value.
- **Resolving a single-valued member.** Both notifications carry the entry's position in the map (`xmi/load-mixed`). ADR 0018 had the member's notification without a position, which was not recorded.
- **XMI writer.** Text is written where it stands, escaped as the text of an element is; a comment as `<!--…-->` and a CDATA section as `<![CDATA[…]]>`, neither escaped. None of them gets indentation or a line break, while the elements between them keep their own, so text is followed by the next element's indentation. This is what Java EMF's XMI resource writes with default options.
- **XMI reader.** Unchanged. With default options Java EMF keeps the elements of mixed content as entries and drops the text, comments, CDATA sections and processing instructions between them, and so does Sapwood. A document written from mixed content therefore does not come back whole, on either runtime.

## Where Sapwood differs from Java EMF

- **A comment or CDATA section the encoding cannot hold** is refused with `IllegalArgument`, since neither can carry a character reference. Java EMF writes a byte that reads back as another character. Unit test in `packages/xmi/test/writer.test.ts`.
- **Refused, with unit tests** (`packages/core/test/mixed-content.test.ts`):
  - text, a comment or CDATA in a map that does not hold mixed content: `IllegalArgument`, where Java EMF throws a `RuntimeException`;
  - replacing an entry of one of the three by an entry of another of them: `Unsupported`. Java EMF reports a change of the old entry's feature to the new entry's value.
- **Reproduced, not corrected.** A comment that holds `--` and a CDATA section that holds `]]>` are written as they are, as on Java EMF, which gives a document no XML reader takes back.

## Not done

- **Reading mixed content.** Java EMF reads the text only when the load asks for extended metadata (`OPTION_EXTENDED_META_DATA`). Probes on Java EMF (December 2026; not part of the suite) showed that this option is a second dialect, not a switch for text:
  - Text is kept with its whitespace, so indentation becomes text. Text before the end tag of a top-level object is dropped; in a nested mixed element it is kept.
  - CDATA sections are read as text and comments are dropped, unless `OPTION_USE_LEXICAL_HANDLER` is also set. A processing instruction becomes an entry.
  - A resource loaded this way is saved this way from then on: nothing is formatted inside a mixed element, features outside feature maps are written before the maps, and a non-containment member of a map is written as text content (`<uses>#//@parts.0</uses>`) in place of `href`.
  - Documents that load with default options can fail: a member with `kind="element"` given as an XML attribute is `FeatureNotFound`.
  - Only classes with feature maps are affected; the suite's other documents load and save the same with the option.

  Sapwood's reader and writer have no such mode. It would be a reader and a writer dialect of its own, with scenarios for each rule above, and it is not needed for the round trip with default options. **Decided (December 2026): Sapwood does not carry this dialect.** It matters only to models made from XML Schemas that use mixed content; a project that needs it can raise the question again.
- **Wildcards**: entries of features the class does not declare (`elementWildcard` and `attributeWildcard` other than `:mixed`), and processing instructions as entries.
- **A group map inside a mixed class**, a mixed class that inherits element features, and a subclass of a mixed class that is not mixed itself (on Java EMF its inherited element features fail).
- **emfjson** has no form for any feature map (ADR 0018).

## Consequences

- The three text features are shared by every model. A listener tells them from a class's own features by identity (`MixedContent.text`) or by the notification's feature ID, -1.
- The XMI writer's elements can be raw text; its layout rule is that an element ends its line and raw text does not.
