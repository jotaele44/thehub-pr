"""Follow client-helper calls from a GUI handler to the backend route they reach.

GUI handlers often reach the backend through a small client layer rather than
calling ``fetch`` themselves:

* a wrapper that prefixes a path (``call("/x")`` ->
  ``federation.request("/runs" + path)`` -> ``fetch(`${baseUrl}${path}`)``);
* a method on a client object, either an exported object literal
  (``federation.request``) or one returned by a factory
  (``createAirspaceClient(apiBase)`` returning ``{ queryArea() {...} }``), where
  the object may arrive as a destructured hook parameter.

This module inlines those calls: each helper's parameters are replaced by the
argument text of the call (or the parameter's default), adjacent string
literals are folded, and the walk stops at a ``fetch`` whose target is known.
It is deliberately conservative. A call is only reported when its method and
path match exactly one backend route; anything it cannot follow is dropped, so
it never invents a route and never reports a method mismatch.

When the target starts with a base-URL expression (``${apiBase}/gis/query``),
the base is not evaluated. The remaining path must then match the end of
exactly one route whose leading segments are a static mount prefix (for
example ``/api``); the route's own method must match too.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from .jsx_text import Dialect, comment_spans
from .resolver import ResolutionIndex, ResolvedRoute

IDENT = r"[A-Za-z_$][\w$]*"
CALLEE = re.compile(rf"(?<![\w$.])(?:({IDENT})\s*\.\s*)?({IDENT})\s*\(")
NOT_CALLS = {
    "if",
    "for",
    "while",
    "switch",
    "catch",
    "return",
    "function",
    "typeof",
    "new",
    "await",
    "async",
    "super",
}
FETCH_RECEIVERS = {None, "window", "globalThis", "self"}
BASE_NAME = re.compile(r"(?:base|api|origin|root|host)", re.I)
FETCH_WRAPPER_DEFAULT = re.compile(
    r"(?:(?:window|globalThis|self)\s*\.\s*)?fetch"
    r"|(?:async\s*)?\(?[\w$,\s]*\)?\s*=>\s*(?:(?:window|globalThis|self)\s*\.\s*)?fetch\s*\(.*\)",
    re.S,
)
MAX_DEPTH = 6


@dataclass(frozen=True)
class FunctionDef:
    rel: str
    source: str
    params: list[tuple[str | None, str | None]]
    body: str
    start: int  # offset of the definition in ``source``
    body_end: int


@dataclass(frozen=True)
class Scope:
    """Substitutions visible to functions defined inside ``span`` of ``rel``.

    Scopes form a chain, so a helper sees the bindings of the function or
    factory it is lexically defined in, not those of whoever called it.
    """

    rel: str = ""
    span: tuple[int, int] = (0, 0)
    env: dict[str, str] = field(default_factory=dict)
    parent: Scope | None = None


def _visible_env(scope: Scope | None, definition: FunctionDef) -> dict[str, str]:
    while scope is not None:
        if scope.rel == definition.rel and scope.span[0] <= definition.start < scope.span[1]:
            return scope.env
        scope = scope.parent
    return {}


@dataclass(frozen=True)
class HelperRoute:
    route: ResolvedRoute
    chain: tuple[str, ...]


# -- lexical helpers ---------------------------------------------------------


@lru_cache(maxsize=512)
def _mask(text: str) -> str:
    """Blank comments and the contents of string/template literals, keeping length."""
    out = list(text)
    i, n = 0, len(text)
    while i < n:
        char = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if char == "/" and nxt == "/":
            end = text.find("\n", i)
            end = n if end < 0 else end
            out[i:end] = " " * (end - i)
            i = end
            continue
        if char == "/" and nxt == "*":
            end = text.find("*/", i + 2)
            end = n if end < 0 else end + 2
            out[i:end] = " " * (end - i)
            i = end
            continue
        if char in "'\"`":
            j = i + 1
            while j < n and text[j] != char:
                j += 2 if text[j] == "\\" else 1
            end = min(j, n)
            out[i + 1 : end] = " " * (end - i - 1)
            i = end + 1
            continue
        i += 1
    return "".join(out)


def _matching(masked: str, open_index: int) -> int | None:
    pairs = {"(": ")", "[": "]", "{": "}"}
    stack: list[str] = []
    for index in range(open_index, len(masked)):
        char = masked[index]
        if char in pairs:
            stack.append(pairs[char])
        elif char in ")]}":
            if not stack or stack.pop() != char:
                return None
            if not stack:
                return index
    return None


def _split_top_level(text: str) -> list[str]:
    masked = _mask(text)
    parts: list[str] = []
    depth = 0
    start = 0
    for index, char in enumerate(masked):
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
        elif char == "," and depth == 0:
            parts.append(text[start:index].strip())
            start = index + 1
    tail = text[start:].strip()
    if tail or parts:
        parts.append(tail)
    return [part for part in parts if part]


def _params(params_text: str) -> list[tuple[str | None, str | None]]:
    result: list[tuple[str | None, str | None]] = []
    for part in _split_top_level(params_text):
        match = re.fullmatch(rf"({IDENT})\s*(?:=\s*(.+))?", part, re.S)
        if match is None:
            result.append((None, None))  # destructuring or rest: not substituted
        else:
            result.append((match.group(1), match.group(2)))
    return result


def _expression_end(text: str, masked: str, start: int) -> int:
    depth = 0
    index = start
    while index < len(masked):
        char = masked[index]
        if char in "([{":
            depth += 1
        elif char in ")]}":
            if depth == 0:
                return index
            depth -= 1
        elif depth == 0 and char in ";,":
            return index
        elif depth == 0 and char == "\n":
            before = masked[start:index].rstrip()
            after = masked[index:].lstrip()
            if (
                before
                and before[-1] not in "+-*/%=?:&|,(.<>!"
                and not after.startswith((".", "?", ":", "+", "|", "&", "-", "*", "/"))
            ):
                return index
        index += 1
    return index


def _function_at(rel: str, source: str, masked: str, header: re.Match[str]) -> FunctionDef | None:
    """Build a definition from a header match ending just after the ``(`` or param name."""
    params: list[tuple[str | None, str | None]]
    if header.group("single") is not None:
        params = [(header.group("single"), None)]
        cursor = header.end()
    else:
        open_index = header.end() - 1
        close = _matching(masked, open_index)
        if close is None:
            return None
        params = _params(source[open_index + 1 : close])
        cursor = close + 1
    rest = masked[cursor:]
    arrow = re.match(r"\s*(?::[^={]*)?\s*(=>)?\s*", rest)
    assert arrow is not None
    body_start = cursor + arrow.end()
    if body_start < len(masked) and masked[body_start] == "{":
        end = _matching(masked, body_start)
        if end is None:
            return None
        return FunctionDef(rel, source, params, source[body_start + 1 : end], header.start(), end)
    if not arrow.group(1):
        return None
    end = _expression_end(source, masked, body_start)
    return FunctionDef(rel, source, params, source[body_start:end], header.start(), end)


@lru_cache(maxsize=4096)
def _function_defs(rel: str, source: str, name: str) -> tuple[FunctionDef, ...]:
    masked = _mask(source)
    escaped = re.escape(name)
    headers = (
        re.compile(
            rf"\b(?:async\s+)?function\s*\*?\s*{escaped}\s*(?P<single>(?!))?\("
        ),
        re.compile(
            rf"\b(?:const|let|var)\s+{escaped}\s*=\s*(?:async\s+)?"
            rf"(?:function\b[^(]*)?(?:(?P<single>{IDENT})\s*(?==>)|\()"
        ),
    )
    found: list[FunctionDef] = []
    for pattern in headers:
        for header in pattern.finditer(masked):
            definition = _function_at(rel, source, masked, header)
            if definition is not None:
                found.append(definition)
    return tuple(found)


# -- substitution and folding -----------------------------------------------


def _wrap(value: str) -> str:
    value = value.strip()
    if re.fullmatch(r"(['\"])(?:\\.|(?!\1)[^\\])*\1", value, re.S) or re.fullmatch(
        rf"{IDENT}(?:\s*\.\s*{IDENT})*", value
    ):
        return value
    return f"({value})"


def _substitute(text: str, mapping: dict[str, str]) -> str:
    if not mapping:
        return text
    out: list[str] = []
    i, n = 0, len(text)
    while i < n:
        char = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if char == "/" and nxt in "/*":
            end = text.find("\n" if nxt == "/" else "*/", i + 2)
            end = n if end < 0 else end + (0 if nxt == "/" else 2)
            out.append(text[i:end])
            i = end
            continue
        if char in "'\"":
            j = i + 1
            while j < n and text[j] != char:
                j += 2 if text[j] == "\\" else 1
            out.append(text[i : j + 1])
            i = j + 1
            continue
        if char == "`":
            j = i + 1
            out.append("`")
            while j < n and text[j] != "`":
                if text[j] == "\\":
                    out.append(text[j : j + 2])
                    j += 2
                    continue
                if text[j] == "$" and j + 1 < n and text[j + 1] == "{":
                    close = _matching(_mask(text[j + 1 :]), 0)
                    if close is None:
                        out.append(text[j:])
                        j = n
                        break
                    inner = text[j + 2 : j + 1 + close]
                    out.append("${" + _substitute(inner, mapping) + "}")
                    j = j + 2 + close
                    continue
                out.append(text[j])
                j += 1
            out.append("`" if j < n else "")
            i = j + 1
            continue
        match = re.match(IDENT, text[i:]) if (char.isalpha() or char in "_$") else None
        if match is not None:
            token = match.group()
            previous = text[:i].rstrip()
            following = text[i + len(token) :].lstrip()
            member = previous.endswith(".") and not previous.endswith("...")
            if token in mapping and not member and not (
                previous.endswith(("{", ",")) and following.startswith(":")
            ):
                if previous.endswith(("{", ",")) and following.startswith(("}", ",")):
                    out.append(f"{token}: {mapping[token]}")
                else:
                    out.append(mapping[token])
            else:
                out.append(token)
            i += len(token)
            continue
        out.append(char)
        i += 1
    return "".join(out)


_PAREN_LITERAL = re.compile(r"(?<![\w$)\]])\(\s*((['\"])(?:\\.|(?!\2)[^\\])*\2)\s*\)", re.S)
_CONCAT = re.compile(r"(['\"])((?:\\.|(?!\1)[^\\])*)\1\s*\+\s*(['\"])((?:\\.|(?!\3)[^\\])*)\3", re.S)
_TEMPLATE_LITERAL_PART = re.compile(r"\$\{\s*(['\"])([^'\"`$\\]*)\1\s*\}")


def _fold(text: str) -> str:
    for _ in range(12):
        folded = _PAREN_LITERAL.sub(lambda match: match.group(1), text)
        folded = _CONCAT.sub(lambda match: '"' + match.group(2) + match.group(4) + '"', folded)
        folded = _TEMPLATE_LITERAL_PART.sub(lambda match: match.group(2), folded)
        if folded == text:
            return text
        text = folded
    return text


# -- targets and routes -----------------------------------------------------


def _split_plus(expression: str) -> list[str]:
    masked = _mask(expression)
    parts: list[str] = []
    depth = 0
    start = 0
    for index, char in enumerate(masked):
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
        elif (
            char == "+"
            and depth == 0
            and masked[index - 1 : index] != "+"
            and masked[index + 1 : index + 2] not in {"+", "="}
        ):
            parts.append(expression[start:index])
            start = index + 1
    parts.append(expression[start:])
    return parts


def _template_content(expression: str) -> str | None:
    """Template-literal text equal to a string expression, or None.

    ``"/" + runId + "/control"`` becomes ``/${runId}/control``; a literal or a
    template is returned as its text. Anything else is not a string we can read.
    """
    expression = expression.strip()
    while expression.startswith("(") and _matching(_mask(expression), 0) == len(expression) - 1:
        expression = expression[1:-1].strip()
    literal = re.fullmatch(r"(['\"])((?:\\.|(?!\1)[^\\])*)\1", expression, re.S)
    if literal:
        return literal.group(2)
    template = re.fullmatch(r"`([^`]*)`", expression, re.S)
    if template:
        return _expand_template(template.group(1))
    parts = _split_plus(expression)
    if len(parts) < 2:
        return None
    pieces = [_template_content(part) for part in parts]
    if all(piece is None for piece in pieces):
        return None  # arithmetic, not a string
    return "".join(
        piece if piece is not None else "${" + part.strip() + "}"
        for piece, part in zip(pieces, parts, strict=True)
    )


def _expand_template(content: str) -> str:
    """Inline ``${...}`` parts of a template that are themselves string expressions."""
    out: list[str] = []
    index = 0
    while index < len(content):
        if content.startswith("${", index):
            close = _matching(_mask(content[index + 1 :]), 0)
            if close is not None:
                inner = content[index + 2 : index + 1 + close]
                expanded = _template_content(inner) if re.search(r"['\"`]", inner) else None
                out.append(expanded if expanded is not None else "${" + inner + "}")
                index += close + 2
                continue
        out.append(content[index])
        index += 1
    return "".join(out)


def _target(argument: str) -> tuple[str, bool] | None:
    """Return (path, base_prefixed) for a fetch target, or None if unknown."""
    content = _template_content(_fold(argument.strip()))
    if content is None:
        return None
    path = content
    base = False
    prefix = re.match(r"\$\{([^{}]*)\}", path)
    if prefix is not None:
        names = re.findall(IDENT, prefix.group(1))
        if not names or not BASE_NAME.search(names[-1]):
            return None
        path = path[prefix.end() :]
        base = True
    path = path.split("?", 1)[0]
    path = re.sub(r"\$\{\s*(?:qs|queryString|query|search|params)\b[^{}]*\}$", "", path, flags=re.I)
    path = re.sub(r"\$\{[^{}]*\}", "{param}", path)
    if not path.startswith("/") or not any(
        segment and not segment.startswith("{") for segment in path.split("/")
    ):
        return None
    return path, base


HTTP_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
METHOD_KEY = re.compile(r"(['\"]?)method\1")


# Every way a source can read "<": options text may join a caller's fragment
# from one file to a helper's from another, so its own dialect is not known.
_DIALECTS: tuple[Dialect, ...] = ("js", "tsx", "ts")


def _strip_comments(text: str) -> str | None:
    """``text`` with every comment replaced by a space, or None if that depends on the dialect.

    A comment in front of a key or a spread would otherwise hide it, and a
    comma, colon or brace inside one would split or nest the object literal.
    The lexer knows strings, templates and regular expressions, so ``//`` or
    ``/*`` inside one of those is left alone. A ``<`` can open JSX, TypeScript
    type parameters or a type assertion, and each reading can hide or reveal
    the comments after it, so when the readings disagree nothing is stripped.
    """
    readings = {tuple(comment_spans(text, dialect=dialect)) for dialect in _DIALECTS}
    if len(readings) != 1:
        return None
    spans = readings.pop()
    if not spans:
        return text
    parts: list[str] = []
    last = 0
    for start, end in spans:
        parts.append(text[last:start])
        parts.append(" ")
        last = end
    parts.append(text[last:])
    return "".join(parts)


def _unwrap(expression: str) -> str:
    """Drop parentheses that enclose the whole expression."""
    value = expression.strip()
    while value.startswith("(") and _matching(_mask(value), 0) == len(value) - 1:
        value = value[1:-1].strip()
    return value


def _method_literal(value: str) -> str | None:
    if len(value) >= 2 and value[0] in "'\"" and value[-1] == value[0]:
        method = value[1:-1].upper()
        if method in HTTP_METHODS:
            return method
    return None


def _top_level_index(masked: str, tokens: tuple[str, ...], last: bool) -> tuple[int, str] | None:
    """Offset of the first (or last) depth-0 occurrence of any token."""
    found: tuple[int, str] | None = None
    depth = 0
    index = 0
    while index < len(masked):
        char = masked[index]
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
        elif depth == 0:
            token = next((t for t in tokens if masked.startswith(t, index)), None)
            if token is not None:
                found = (index, token)
                if not last:
                    return found
                index += len(token)
                continue
        index += 1
    return found


def _member_method(expression: str) -> str | None:
    """Method read as ``<options>.method``: '' when unset, None when unknown."""
    value = expression.strip()
    if not value.endswith("method") or value[:-6].rstrip()[-1:] != ".":
        return None
    base = value[:-6].rstrip()[:-1].rstrip()
    if base.endswith("?"):  # optional chaining, ``options?.method``
        base = base[:-1]
    return _options_method(base)


def _method_value(expression: str) -> str | None:
    """The value of a ``method:`` property: the method, '' for undefined, or None."""
    value = _unwrap(expression)
    literal = _method_literal(value)
    if literal is not None:
        return literal
    if value == "undefined":
        return ""
    fallback = _top_level_index(_mask(value), ("||", "??"), last=True)
    if fallback is not None:
        position, token = fallback
        default = _method_literal(value[position + len(token) :].strip())
        if default is None:
            return None
        chosen = _member_method(value[:position])
        if chosen is None:
            return None
        return chosen or default
    return _member_method(value)


def _options_method(expression: str) -> str | None:
    """Method set by a fetch options expression: '' when it sets none, None when unknown.

    Caller options reach here already substituted (as ``({...})``) and absent
    arguments as ``undefined``. Anything still opaque, such as a bare
    identifier, a call or a spread of one, may carry any method, so nothing is
    assumed. Properties apply in order, as in JavaScript: a later spread or
    ``method`` replaces an earlier one. Comments are not code and are removed
    first; when what counts as a comment depends on how a ``<`` is read, the
    method is unknown.
    """
    stripped = _strip_comments(expression)
    if stripped is None:
        return None
    value = _unwrap(stripped)
    if value in ("", "undefined", "null"):
        return ""
    if not value.startswith("{") or _matching(_mask(value), 0) != len(value) - 1:
        return None
    method: str | None = ""
    for entry in _split_top_level(value[1:-1]):
        if entry.startswith("..."):
            spread = _options_method(entry[3:])
            if spread != "":
                method = spread
            continue
        colon = _top_level_index(_mask(entry), (":",), last=False)
        if colon is None:
            # Shorthand (``method``) or a method definition (``method() {}``).
            if re.match(r"method\b", entry):
                method = None
            continue
        key = entry[: colon[0]].strip()
        if key.startswith("["):
            method = None  # a computed key may name ``method``
        elif METHOD_KEY.fullmatch(key):
            method = _method_value(entry[colon[0] + 1 :])
    return method


def _method(options: str) -> str | None:
    """HTTP method of a fetch options argument; None when it cannot be known."""
    method = _options_method(options)
    if method is None:
        return None
    return method or "GET"


def _segments_match(actual: list[str], requested: list[str]) -> bool:
    return len(actual) == len(requested) and all(
        a == r or (a.startswith("{") and a.endswith("}")) or (r.startswith("{") and r.endswith("}"))
        for a, r in zip(actual, requested, strict=True)
    )


def _match_route(index: ResolutionIndex, method: str, path: str, base: bool) -> ResolvedRoute | None:
    requested = path.strip("/").split("/")
    candidates: list[ResolvedRoute] = []
    for route in index.routes:
        if route.method != method:
            continue
        actual = route.path.strip("/").split("/")
        if not base:
            if _segments_match(actual, requested):
                candidates.append(route)
            continue
        if len(actual) < len(requested):
            continue
        mount, tail = actual[: len(actual) - len(requested)], actual[len(actual) - len(requested) :]
        if any(segment.startswith("{") for segment in mount):
            continue
        if _segments_match(tail, requested):
            candidates.append(route)
    return candidates[0] if len(candidates) == 1 else None


# -- receivers ----------------------------------------------------------------


@dataclass(frozen=True)
class ObjectLiteral:
    rel: str
    source: str
    start: int  # offset of "{"
    end: int  # offset of the matching "}"
    scope: Scope


def _read(repo_root: Path, rel: str) -> str | None:
    path = repo_root / rel
    if not path.is_file():
        return None
    return path.read_text(encoding="utf-8", errors="replace")


def _object_from_value(
    rel: str,
    source: str,
    value_start: int,
    repo_root: Path,
    index: ResolutionIndex,
    depth: int,
) -> ObjectLiteral | None:
    """Resolve the expression starting at ``value_start`` to an object literal."""
    masked = _mask(source)
    rest = masked[value_start:]
    if rest.startswith("{"):
        end = _matching(masked, value_start)
        return None if end is None else ObjectLiteral(rel, source, value_start, end, Scope())
    memo = re.match(r"(?:React\.)?useMemo\s*\(\s*\(\s*\)\s*=>\s*", rest)
    if memo is not None:
        value_start += memo.end()
        rest = masked[value_start:]
    call = re.match(rf"(?:new\s+)?({IDENT})\s*\(", rest)
    if call is None:
        return None
    open_index = value_start + call.end() - 1
    close = _matching(masked, open_index)
    if close is None:
        return None
    arguments = _split_top_level(source[open_index + 1 : close])
    factory = _resolve_function(call.group(1), rel, source, repo_root, index)
    if factory is None:
        return None
    return _factory_object(factory, arguments)


def _depth_at(masked: str, position: int) -> int:
    depth = 0
    for char in masked[:position]:
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
    return depth


def _factory_object(factory: FunctionDef, arguments: list[str]) -> ObjectLiteral | None:
    masked = _mask(factory.source)
    body_start = factory.source.find(factory.body, factory.start)
    if body_start < 0:
        return None
    body_masked = masked[body_start : body_start + len(factory.body)]
    returns = [
        m
        for m in re.finditer(r"\breturn\s*\(?\s*\{", body_masked)
        if _depth_at(body_masked, m.start()) == 0
    ]
    if len(returns) == 1:
        literal_start = body_start + returns[0].end() - 1
    elif body_masked.lstrip().startswith("({"):
        literal_start = body_start + body_masked.index("{")
    else:
        return None
    end = _matching(masked, literal_start)
    if end is None:
        return None
    env = _bind(factory.params, arguments, {})
    return ObjectLiteral(
        factory.rel,
        factory.source,
        literal_start,
        end,
        Scope(factory.rel, (factory.start, factory.body_end), env),
    )


def _resolve_function(
    name: str, rel: str, source: str, repo_root: Path, index: ResolutionIndex
) -> FunctionDef | None:
    local = _function_defs(rel, source, name)
    if len(local) == 1:
        return local[0]
    if local:
        return None
    binding = index.imports.get(rel, {}).get(name)
    if binding is None:
        return None
    module_rel, original = binding
    module_source = _read(repo_root, module_rel)
    if module_source is None or original == "default":
        return None
    remote = _function_defs(module_rel, module_source, original)
    return remote[0] if len(remote) == 1 else None


def _enclosing_destructuring(source: str, offset: int, name: str) -> tuple[str, int, int] | None:
    """The function around ``offset`` whose first parameter destructures ``name``."""
    masked = _mask(source)
    header = re.compile(
        rf"\b(?:function\s+({IDENT})\s*|(?:const|let|var)\s+({IDENT})\s*=\s*(?:async\s+)?)"
        r"(?P<paren>\()\s*\{"
    )
    found: list[tuple[str, int, int]] = []
    for match in header.finditer(masked):
        pattern_start = match.end() - 1
        pattern_end = _matching(masked, pattern_start)
        if pattern_end is None:
            continue
        names = {
            part.split(":")[-1].split("=")[0].strip()
            for part in _split_top_level(source[pattern_start + 1 : pattern_end])
        }
        if name not in names:
            continue
        paren_end = _matching(masked, match.start("paren"))
        if paren_end is None:
            continue
        body = re.match(r"\s*(?:=>\s*)?\{", masked[paren_end + 1 :])
        if body is None:
            continue
        body_start = paren_end + 1 + body.end() - 1
        body_end = _matching(masked, body_start)
        if body_end is not None and body_start < offset < body_end:
            found.append((match.group(1) or match.group(2), match.start(), body_end))
    if not found:
        return None
    return max(found, key=lambda item: item[1])  # innermost


def _receiver_object(
    receiver: str,
    rel: str,
    source: str,
    offset: int,
    repo_root: Path,
    index: ResolutionIndex,
    depth: int = 0,
) -> ObjectLiteral | None:
    if depth > 3:
        return None
    masked = _mask(source)
    bindings = [
        m
        for m in re.finditer(rf"\b(?:const|let|var)\s+{re.escape(receiver)}\s*=\s*", masked)
        if offset < 0 or m.start() < offset
    ]
    if bindings:
        return _object_from_value(rel, source, bindings[-1].end(), repo_root, index, depth)

    binding = index.imports.get(rel, {}).get(receiver)
    if binding is not None:
        module_rel, original = binding
        module_source = _read(repo_root, module_rel)
        if module_source is None or original == "default":
            return None
        exported = re.search(
            rf"\bexport\s+const\s+{re.escape(original)}\s*=\s*", _mask(module_source)
        )
        if exported is None:
            return None
        return _object_from_value(
            module_rel, module_source, exported.end(), repo_root, index, depth + 1
        )

    if offset < 0:
        return None
    enclosing = _enclosing_destructuring(source, offset, receiver)
    if enclosing is None:
        return None
    function_name, _, _ = enclosing
    resolved: list[ObjectLiteral] = []
    callers: list[tuple[str, str, str]] = [(rel, source, function_name)]
    for caller_rel, imported in index.imports.items():
        for local, (module_rel, original) in imported.items():
            if module_rel == rel and original == function_name and caller_rel != rel:
                caller_source = _read(repo_root, caller_rel)
                if caller_source is not None:
                    callers.append((caller_rel, caller_source, local))
    for caller_rel, caller_source, local in callers:
        caller_masked = _mask(caller_source)
        for call in re.finditer(rf"(?<![\w$.]){re.escape(local)}\s*\(\s*\{{", caller_masked):
            if re.search(r"\bfunction\s*$", caller_masked[: call.start()]) or re.search(
                r"\b(?:const|let|var)\s*$", caller_masked[: call.start()]
            ):
                continue
            literal_start = call.end() - 1
            literal_end = _matching(caller_masked, literal_start)
            if literal_end is None:
                continue
            value: str | None = None
            for part in _split_top_level(caller_source[literal_start + 1 : literal_end]):
                pair = re.fullmatch(rf"({IDENT})\s*(?::\s*({IDENT}))?", part)
                if pair is not None and pair.group(1) == receiver:
                    value = pair.group(2) or pair.group(1)
            if value is None:
                continue
            target = _receiver_object(
                value, caller_rel, caller_source, call.start(), repo_root, index, depth + 1
            )
            if target is None:
                return None
            resolved.append(target)
    if not resolved:
        return None
    first = resolved[0]
    if any((item.rel, item.start) != (first.rel, first.start) for item in resolved):
        return None
    return first


def _object_member(
    literal: ObjectLiteral, name: str, repo_root: Path, index: ResolutionIndex
) -> FunctionDef | None:
    masked = _mask(literal.source)
    inner_start = literal.start + 1
    depth = 0
    index_ = inner_start
    member_starts: list[int] = [inner_start]
    while index_ < literal.end:
        char = masked[index_]
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth -= 1
        elif char == "," and depth == 0:
            member_starts.append(index_ + 1)
        index_ += 1
    escaped = re.escape(name)
    for start in member_starts:
        segment = masked[start : literal.end]
        method = re.match(rf"\s*(?:async\s+)?{escaped}\s*(?P<single>(?!))?\(", segment)
        if method is not None:
            header = re.compile(rf"(?:async\s+)?{escaped}\s*(?P<single>(?!))?\(").search(
                masked, start
            )
            if header is not None:
                return _function_at(literal.rel, literal.source, masked, header)
        prop = re.match(rf"\s*{escaped}\s*:\s*", segment)
        if prop is not None:
            value_start = start + prop.end()
            value = re.compile(rf"(?:async\s+)?(?:function\b[^(]*)?(?:(?P<single>{IDENT})\s*(?==>)|\()")
            header = value.match(masked, value_start)
            if header is not None:
                definition = _function_at(literal.rel, literal.source, masked, header)
                if definition is not None:
                    return definition
            ref = re.match(rf"({IDENT})\s*(?:,|$)", masked[value_start : literal.end].strip() + ",")
            if ref is not None:
                return _resolve_function(ref.group(1), literal.rel, literal.source, repo_root, index)
        shorthand = re.match(rf"\s*{escaped}\s*(?:,|$)", segment.split(",", 1)[0] + ",")
        if shorthand is not None and re.fullmatch(rf"\s*{escaped}\s*", segment.split(",", 1)[0]):
            return _resolve_function(name, literal.rel, literal.source, repo_root, index)
    return None


# -- inlining -------------------------------------------------------------------


def _bind(
    params: list[tuple[str | None, str | None]], arguments: list[str], outer: dict[str, str]
) -> dict[str, str]:
    mapping = dict(outer)
    for position, (name, default) in enumerate(params):
        if name is None:
            continue
        value = arguments[position] if position < len(arguments) else default
        if value is None:
            # An absent argument with no default is undefined, as in JavaScript.
            # Binding it keeps `fetch(url, init)` called without `init` apart
            # from options the caller passed but the inliner could not follow.
            mapping[name] = "undefined"
            continue
        if position >= len(arguments) and FETCH_WRAPPER_DEFAULT.fullmatch(value.strip()):
            mapping[name] = "fetch"
        else:
            mapping[name] = _wrap(value)
    return mapping


def _inline(
    definition: FunctionDef,
    arguments: list[str],
    scope: Scope,
    repo_root: Path,
    index: ResolutionIndex,
    depth: int,
    chain: tuple[str, ...],
) -> list[HelperRoute]:
    mapping = _bind(definition.params, arguments, _visible_env(scope, definition))
    body = _fold(_substitute(definition.body, mapping))
    inner = Scope(definition.rel, (definition.start, definition.body_end), mapping, scope)
    return _scan(body, definition.rel, definition.source, -1, inner, repo_root, index, depth + 1, chain)


def _scan(
    text: str,
    rel: str,
    source: str,
    offset: int,
    scope: Scope,
    repo_root: Path,
    index: ResolutionIndex,
    depth: int,
    chain: tuple[str, ...],
) -> list[HelperRoute]:
    if depth > MAX_DEPTH:
        return []
    found: list[HelperRoute] = []
    masked = _mask(text)
    for call in CALLEE.finditer(masked):
        receiver, name = call.group(1), call.group(2)
        if name in NOT_CALLS:
            continue
        open_index = call.end() - 1
        close = _matching(masked, open_index)
        if close is None:
            continue
        arguments = _split_top_level(text[open_index + 1 : close])
        label = f"{receiver}.{name}" if receiver else name
        if label in chain:
            continue  # recursion
        if name == "fetch" and receiver in FETCH_RECEIVERS:
            if not arguments:
                continue
            target = _target(arguments[0])
            if target is None:
                continue
            method = _method(arguments[1] if len(arguments) > 1 else "")
            if method is None:
                continue
            route = _match_route(index, method, *target)
            if route is not None and len(chain) > 0:
                found.append(HelperRoute(route, (*chain, label)))
            continue
        call_scope = scope
        if receiver is None:
            definition = _resolve_function(name, rel, source, repo_root, index)
        else:
            literal = _receiver_object(receiver, rel, source, offset, repo_root, index)
            if literal is None:
                continue
            definition = _object_member(literal, name, repo_root, index)
            if literal.scope.env:
                call_scope = literal.scope
        if definition is None:
            continue
        found.extend(
            _inline(definition, arguments, call_scope, repo_root, index, depth, (*chain, label))
        )
    return found


def client_helper_routes(
    contexts: list[tuple[str, str, str]], repo_root: Path, index: ResolutionIndex
) -> list[HelperRoute]:
    """Backend routes reached through client helpers from each ``(rel, source, text)``.

    ``text`` is a handler body taken from ``source``; its offset there is used to
    find the function whose destructured parameters supply a client object.
    """
    routes: list[HelperRoute] = []
    seen: set[tuple[str, str]] = set()
    for rel, source, text in contexts:
        offset = source.find(text) if text else -1
        for item in _scan(text, rel, source, offset, Scope(), repo_root, index, 0, ()):
            if item.route.key not in seen:
                seen.add(item.route.key)
                routes.append(item)
    return routes


def synthesized_fetches(routes: list[HelperRoute]) -> str:
    """Render resolved routes as literal fetch calls the intent scanner can read."""
    return "\n".join(
        f'fetch("{item.route.path}", {{ method: "{item.route.method}" }})' for item in routes
    )
