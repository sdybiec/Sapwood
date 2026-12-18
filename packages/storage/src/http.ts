import type { StoredContents, URI, URIHandler } from "@emf-sapwood/core";

/** Options for {@link HttpURIHandler}. */
export interface HttpURIHandlerOptions {
  /** The fetch function to use; the global `fetch` unless another is given. */
  readonly fetch?: typeof fetch;
  /**
   * Headers sent with every request, such as an `Authorization` header. A function is called
   * for each request, so a token can be refreshed between them.
   */
  readonly headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  /** The schemes served; `http` and `https` unless others are given. */
  readonly schemes?: readonly string[];
}

/**
 * Stores contents on a web server: `read` is a `GET`, `write` a `PUT` with the format's content
 * type, `exists` a `HEAD` and `delete` a `DELETE`. A `404` or `410` means nothing is stored; any
 * other status that is not a success rejects. Works wherever `fetch` does: browsers, Node.js,
 * workers. See docs/decisions/0050.
 */
export class HttpURIHandler implements URIHandler {
  readonly #fetch: typeof fetch;
  readonly #headers: HttpURIHandlerOptions["headers"];
  readonly #schemes: readonly string[];

  constructor(options: HttpURIHandlerOptions = {}) {
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#headers = options.headers;
    this.#schemes = (options.schemes ?? ["http", "https"]).map((scheme) => scheme.toLowerCase());
  }

  canHandle(uri: URI): boolean {
    return uri.scheme !== null && this.#schemes.includes(uri.scheme.toLowerCase());
  }

  async read(uri: URI): Promise<StoredContents> {
    const response = await this.#request(uri, "GET");
    if (!response.ok) {
      throw new Error(failure("read", uri, response));
    }
    return {
      contents: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type"),
    };
  }

  async write(uri: URI, contents: Uint8Array, contentType?: string | null): Promise<void> {
    const extra: Record<string, string> = contentType ? { "content-type": contentType } : {};
    const response = await this.#request(uri, "PUT", contents, extra);
    if (!response.ok) {
      throw new Error(failure("write", uri, response));
    }
  }

  async exists(uri: URI): Promise<boolean> {
    const response = await this.#request(uri, "HEAD");
    if (response.ok) {
      return true;
    }
    if (isAbsent(response)) {
      return false;
    }
    throw new Error(failure("check", uri, response));
  }

  async delete(uri: URI): Promise<void> {
    const response = await this.#request(uri, "DELETE");
    if (!response.ok && !isAbsent(response)) {
      throw new Error(failure("delete", uri, response));
    }
  }

  async #request(
    uri: URI,
    method: string,
    body?: Uint8Array,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    const headers =
      typeof this.#headers === "function" ? await this.#headers() : (this.#headers ?? {});
    const init: RequestInit = { method, headers: { ...headers, ...extra } };
    if (body !== undefined) {
      init.body = new Uint8Array(body);
    }
    return this.#fetch(uri.trimFragment().toString(), init);
  }
}

function isAbsent(response: Response): boolean {
  return response.status === 404 || response.status === 410;
}

function failure(action: string, uri: URI, response: Response): string {
  const status = `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
  return `could not ${action} '${uri.trimFragment()}': HTTP ${status}`;
}
