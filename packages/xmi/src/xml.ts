/**
 * A small XML reader for XMI documents: well-formed XML 1.0 or 1.1 without a document type
 * declaration. It yields the document's elements and text one at a time, so that everything
 * before a mistake has been seen when the mistake is reported.
 */

/** Text that is not a well-formed XML document this reader takes. */
export class XmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlError";
  }
}

export type XmlEvent =
  | { readonly kind: "start"; readonly name: string; readonly attributes: ReadonlyArray<readonly [string, string]> }
  | { readonly kind: "end"; readonly name: string }
  | { readonly kind: "text"; readonly text: string }
  /** A processing instruction inside the document element; those outside it are skipped. */
  | { readonly kind: "instruction"; readonly target: string; readonly data: string };

/** What the XML declaration says; the values are null when it does not say or is absent. */
export interface XmlDeclaration {
  readonly version: "1.0" | "1.1" | null;
  readonly encoding: string | null;
}

const NAME_START = String.raw`:A-Z_a-zÀ-ÖØ-öø-˿Ͱ-ͽͿ-῿‌‍⁰-↏Ⰰ-⿯、-퟿\uD800-\uDFFF豈-﷏ﷰ-�`;
const NAME = new RegExp(`[${NAME_START}][${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F\\u2040]*`, "y");
const SPACE = /[ \t\n]*/y;
const DECLARATION = /^<\?xml(?=[ \t\r\n])/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
// Characters a document cannot hold as they are; XML 1.1 allows more of them as references only.
const FORBIDDEN_1_0 = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/;
const FORBIDDEN_1_1 = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u0084\u0086-\u009F￾￿]/;
const TEXT_END = /[<&]/g;
const DOUBLE_QUOTED_END = /["<&]/g;
const SINGLE_QUOTED_END = /['<&]/g;
const ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/**
 * Reads the XML declaration at the start of a text, after an optional byte order mark. Throws
 * `XmlError` for a declaration that is not well formed.
 */
export function readXmlDeclaration(text: string): { readonly declaration: XmlDeclaration; readonly end: number } {
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  if (!DECLARATION.test(text.slice(start, start + 6))) {
    return { declaration: { version: null, encoding: null }, end: start };
  }
  const close = text.indexOf("?>", start);
  if (close < 0) {
    throw new XmlError("the XML declaration is not closed");
  }
  const body = text.slice(start + 5, close);
  const match = /^[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)')(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)'))?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(?:"(?:yes|no)"|'(?:yes|no)'))?[ \t\r\n]*$/.exec(body);
  if (match === null) {
    throw new XmlError("the XML declaration is not well formed");
  }
  const version = match[1] ?? match[2];
  if (version !== "1.0" && version !== "1.1") {
    throw new XmlError(`XML version '${version ?? ""}' is not supported`);
  }
  const encoding = match[3] ?? match[4] ?? null;
  if (encoding !== null && !/^[A-Za-z][A-Za-z0-9._-]*$/.test(encoding)) {
    throw new XmlError(`'${encoding}' is not an encoding name`);
  }
  return { declaration: { version, encoding }, end: close + 2 };
}

/**
 * The elements and text of a document, in order. An element without content gives a start and an
 * end. Throws `XmlError` at the first thing that is not well formed, after yielding what precedes
 * it; a document type declaration is refused.
 */
export function* xmlEvents(document: string): Generator<XmlEvent, void, undefined> {
  // Line ends are one character, as XML has it.
  let text = document.replace(/\r\n?/g, "\n");
  const { declaration, end } = readXmlDeclaration(text);
  const version = declaration.version ?? "1.0";
  let pos = end;
  // Nothing is read past the first character a document cannot hold.
  let limit = text.length;
  const forbidden = (version === "1.1" ? FORBIDDEN_1_1 : FORBIDDEN_1_0).exec(text.slice(pos));
  const lone = LONE_SURROGATE.exec(text.slice(pos));
  for (const found of [forbidden, lone]) {
    if (found !== null) {
      limit = Math.min(limit, pos + found.index);
    }
  }
  const cut = limit < text.length;
  text = text.slice(0, limit);

  /** Where the pattern, a global one, next matches at or after `from`, or -1. */
  const find = (pattern: RegExp, from: number): number => {
    pattern.lastIndex = from;
    const match = pattern.exec(text);
    return match === null ? -1 : match.index;
  };
  const fail = (message: string): never => {
    throw new XmlError(message);
  };
  /** Fails for text that ended early: at a character it cannot hold, or just too soon. */
  const ended = (what: string): never => fail(cut ? "the document holds a character XML does not allow" : `the document ends inside ${what}`);
  const skipSpace = (): boolean => {
    SPACE.lastIndex = pos;
    SPACE.exec(text);
    const moved = SPACE.lastIndex > pos;
    pos = SPACE.lastIndex;
    return moved;
  };
  const name = (): string => {
    NAME.lastIndex = pos;
    const match = NAME.exec(text);
    if (match === null) {
      return pos >= text.length ? ended("a tag") : fail(`a name was expected at character ${pos}`);
    }
    pos = NAME.lastIndex;
    return match[0];
  };
  /** The character or entity a reference stands for; `pos` is just after its `&`. */
  const reference = (): string => {
    const semicolon = text.indexOf(";", pos);
    if (semicolon < 0) {
      return pos >= text.length || cut ? ended("a reference") : fail("a reference is not closed");
    }
    const body = text.slice(pos, semicolon);
    pos = semicolon + 1;
    if (body.startsWith("#")) {
      const hex = body.startsWith("#x");
      const digits = body.slice(hex ? 2 : 1);
      if (!(hex ? /^[0-9A-Fa-f]+$/ : /^[0-9]+$/).test(digits)) {
        return fail(`'&${body};' is not a character reference`);
      }
      const code = Number.parseInt(digits, hex ? 16 : 10);
      const allowed =
        code <= 0x10ffff &&
        !(code >= 0xd800 && code <= 0xdfff) &&
        code !== 0xfffe &&
        code !== 0xffff &&
        (code >= 0x20 || code === 0x9 || code === 0xa || code === 0xd || (version === "1.1" && code >= 0x1));
      if (!allowed) {
        return fail(`'&${body};' refers to a character XML ${version} does not allow`);
      }
      return String.fromCodePoint(code);
    }
    const value = ENTITIES[body];
    return value ?? fail(`the entity '&${body};' is not declared`);
  };
  /**
   * Skips a comment or a processing instruction at `pos`, if there is one, and says which it was.
   * `instruction` receives the instruction's target and data.
   */
  const skipMisc = (instruction?: (target: string, data: string) => void): boolean => {
    if (text.startsWith("<!--", pos)) {
      const close = text.indexOf("--", pos + 4);
      if (close < 0) {
        return ended("a comment");
      }
      if (text[close + 2] !== ">") {
        return close + 2 >= text.length ? ended("a comment") : fail("'--' is not allowed inside a comment");
      }
      pos = close + 3;
      return true;
    }
    if (text.startsWith("<?", pos)) {
      pos += 2;
      const target = name();
      if (target.toLowerCase() === "xml") {
        return fail("an XML declaration is only allowed at the very start of a document");
      }
      const close = text.indexOf("?>", pos);
      if (close < 0) {
        return ended("a processing instruction");
      }
      if (close > pos && !/[ \t\n]/.test(text[pos] as string)) {
        return fail("a processing instruction's target is not followed by a space");
      }
      instruction?.(target, text.slice(pos, close).replace(/^[ \t\n]+/, ""));
      pos = close + 2;
      return true;
    }
    return false;
  };
  /** Skips what may stand outside the document element. */
  const skipProlog = (): void => {
    for (;;) {
      skipSpace();
      if (text.startsWith("<!DOCTYPE", pos)) {
        fail("a document type declaration is not read");
      }
      if (!skipMisc()) {
        return;
      }
    }
  };

  skipProlog();
  if (pos >= text.length) {
    ended("its prolog; it has no element");
  }
  if (text[pos] !== "<") {
    fail("text is not allowed before the document element");
  }
  const open: string[] = [];
  do {
    if (pos >= text.length) {
      ended(`the element '${open[open.length - 1] as string}'`);
    }
    if (text[pos] !== "<") {
      // Character data, up to the next tag.
      let chunk = "";
      while (pos < text.length && text[pos] !== "<") {
        const stop = find(TEXT_END, pos);
        const next = stop < 0 ? text.length : stop;
        const plain = text.slice(pos, next);
        if (plain.includes("]]>")) {
          fail("']]>' is not allowed in text");
        }
        chunk += plain;
        pos = next;
        if (text[pos] === "&") {
          pos++;
          chunk += reference();
        }
      }
      yield { kind: "text", text: chunk };
      continue;
    }
    if (text.startsWith("<![CDATA[", pos)) {
      const close = text.indexOf("]]>", pos + 9);
      if (close < 0) {
        ended("a CDATA section");
      }
      const chunk = text.slice(pos + 9, close);
      pos = close + 3;
      yield { kind: "text", text: chunk };
      continue;
    }
    let instruction: XmlEvent | null = null;
    if (skipMisc((target, data) => (instruction = { kind: "instruction", target, data }))) {
      if (instruction !== null) {
        yield instruction;
      }
      continue;
    }
    if (text.startsWith("</", pos)) {
      pos += 2;
      const closed = name();
      skipSpace();
      if (text[pos] !== ">") {
        pos >= text.length ? ended("a tag") : fail(`the end tag of '${closed}' is not closed`);
      }
      pos++;
      const expected = open.pop();
      if (closed !== expected) {
        fail(`the end tag of '${closed}' does not match the start tag of '${expected ?? ""}'`);
      }
      yield { kind: "end", name: closed };
      continue;
    }
    if (text.startsWith("<!", pos)) {
      fail("a declaration is not allowed inside an element");
    }
    // A start tag.
    pos++;
    const element = name();
    const attributes: Array<readonly [string, string]> = [];
    const seen = new Set<string>();
    let empty = false;
    for (;;) {
      const spaced = skipSpace();
      if (pos >= text.length) {
        ended("a tag");
      }
      if (text[pos] === ">") {
        pos++;
        break;
      }
      if (text.startsWith("/>", pos)) {
        pos += 2;
        empty = true;
        break;
      }
      if (!spaced) {
        fail(`a space was expected in the tag of '${element}'`);
      }
      const attribute = name();
      if (seen.has(attribute)) {
        fail(`the attribute '${attribute}' appears twice in the tag of '${element}'`);
      }
      seen.add(attribute);
      skipSpace();
      if (text[pos] !== "=") {
        pos >= text.length ? ended("a tag") : fail(`the attribute '${attribute}' has no value`);
      }
      pos++;
      skipSpace();
      const quote = text[pos];
      if (quote !== '"' && quote !== "'") {
        pos >= text.length ? ended("a tag") : fail(`the value of the attribute '${attribute}' is not quoted`);
      }
      pos++;
      let value = "";
      for (;;) {
        const stop = find(quote === '"' ? DOUBLE_QUOTED_END : SINGLE_QUOTED_END, pos);
        if (stop < 0) {
          ended("an attribute value");
        }
        // White space in a value is a space, unless it was written as a reference.
        value += text.slice(pos, stop).replace(/[\t\n]/g, " ");
        pos = stop;
        const found = text[pos];
        pos++;
        if (found === quote) {
          break;
        }
        if (found === "<") {
          fail(`'<' is not allowed in the value of the attribute '${attribute}'`);
        }
        value += reference();
      }
      attributes.push([attribute, value]);
    }
    yield { kind: "start", name: element, attributes };
    if (empty) {
      yield { kind: "end", name: element };
    } else {
      open.push(element);
    }
  } while (open.length > 0);
  // After the document element: comments, processing instructions and white space only.
  for (;;) {
    skipSpace();
    if (pos >= text.length) {
      break;
    }
    if (text.startsWith("<!DOCTYPE", pos) || !skipMisc()) {
      fail("only comments and processing instructions may follow the document element");
    }
  }
  if (cut) {
    ended("its epilog");
  }
}
