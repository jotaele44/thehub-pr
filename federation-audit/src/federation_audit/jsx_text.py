"""Extract the text a JS/JSX source can show a user.

The state-claim check asks whether GUI copy such as "LIVE" or "Certified" is
backed by a backend predicate. Reading raw source with a quote-to-quote regex
also matches comments, identifiers (``ref.current``) and the gap between two
attribute values (``" aria-live="``), so this module walks the source with a
small lexer instead and yields only:

* the contents of string literals (``'...'`` and ``"..."``);
* template literals, with each ``${...}`` expression shown as ``${…}``;
* JSX text between tags, and JSX attribute string values.

Comments, regular-expression literals, identifiers and attribute names are
skipped. TypeScript type parameters (``<T,>(x: T) => x``) are not JSX, and a
``.ts`` file has no JSX at all, so ``<Type>value`` there is a type assertion.
The lexer is deliberately tolerant: malformed input ends a segment early rather
than raising, because an audit must never crash on a source file.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import PurePath

# After one of these characters (or at the start of a file) a "/" begins a
# regular expression and a "<" may begin a JSX element; after an identifier,
# number, ")" or "]" they are operators.
_EXPRESSION_START = set("(,=:[!&|?{};+-*%<>~^")
_EXPRESSION_KEYWORDS = {
    "return",
    "typeof",
    "case",
    "do",
    "else",
    "in",
    "of",
    "new",
    "delete",
    "void",
    "throw",
    "yield",
    "await",
}

# A "<" that opens TypeScript type parameters rather than a JSX tag: a name
# followed by "," or "extends" (``<T,>``, ``<T extends object>``, ``<const T,>``).
# In a .tsx file these are the only ways to write a generic arrow function, and
# no JSX tag name is followed by a comma.
_TYPE_PARAMETERS = re.compile(r"<\s*(?:const\s+)?[A-Za-z_$][\w$]*\s*(?:,|extends\b)")

# TypeScript files that cannot contain JSX.
_NO_JSX_SUFFIXES = {".ts", ".mts", ".cts"}


def allows_jsx(path: str | PurePath) -> bool:
    """Whether a source file at ``path`` can contain JSX (``.ts`` files cannot)."""
    return PurePath(path).suffix.lower() not in _NO_JSX_SUFFIXES


@dataclass(frozen=True)
class TextSegment:
    """One piece of user-visible text and the 0-based offset where it starts."""

    text: str
    offset: int
    kind: str  # "string", "template", "attribute" (a JSX attribute value) or "jsx" (JSX text)


def _is_ident_char(char: str) -> bool:
    return char.isalnum() or char in "_$"


class _Lexer:
    def __init__(self, source: str, *, jsx: bool = True) -> None:
        self.src = source
        self.n = len(source)
        self.jsx = jsx
        self.out: list[TextSegment] = []
        self.comments: list[tuple[int, int]] = []

    # -- shared helpers -------------------------------------------------

    def _skip_line_comment(self, i: int) -> int:
        end = self.src.find("\n", i)
        end = self.n if end < 0 else end
        self.comments.append((i, end))
        return end

    def _skip_block_comment(self, i: int) -> int:
        end = self.src.find("*/", i + 2)
        end = self.n if end < 0 else end + 2
        self.comments.append((i, end))
        return end

    def _string(self, i: int, kind: str = "string") -> int:
        """Read a quoted string starting at ``i``; return the index after it."""
        quote = self.src[i]
        j = i + 1
        while j < self.n:
            char = self.src[j]
            if char == "\\":
                j += 2
                continue
            if char == quote:
                self.out.append(TextSegment(self.src[i + 1 : j], i + 1, kind))
                return j + 1
            if char == "\n" and kind == "string":
                break  # unterminated literal: stop at the line end
            j += 1
        self.out.append(TextSegment(self.src[i + 1 : j], i + 1, kind))
        return j

    def _regex(self, i: int) -> int:
        j = i + 1
        in_class = False
        while j < self.n:
            char = self.src[j]
            if char == "\\":
                j += 2
                continue
            if char == "\n":
                return j
            if in_class:
                in_class = char != "]"
            elif char == "[":
                in_class = True
            elif char == "/":
                j += 1
                while j < self.n and _is_ident_char(self.src[j]):
                    j += 1
                return j
            j += 1
        return j

    def _template(self, i: int) -> int:
        """Read a template literal starting at the backtick at ``i``."""
        parts: list[str] = []
        j = i + 1
        start = j
        while j < self.n:
            char = self.src[j]
            if char == "\\":
                j += 2
                continue
            if char == "`":
                parts.append(self.src[start:j])
                self.out.append(TextSegment("${…}".join(parts), i + 1, "template"))
                return j + 1
            if char == "$" and j + 1 < self.n and self.src[j + 1] == "{":
                parts.append(self.src[start:j])
                j = self._code(j + 2, closing="}")
                start = j
                continue
            j += 1
        parts.append(self.src[start:j])
        self.out.append(TextSegment("${…}".join(parts), i + 1, "template"))
        return j

    # -- code -------------------------------------------------------------

    def _code(self, i: int, closing: str | None = None) -> int:
        """Lex code from ``i``.

        With ``closing`` set, stop after the unmatched ``}`` that ends a
        template or JSX expression; otherwise run to the end of the source.
        """
        depth = 0
        last = ""  # last significant character
        word = ""  # last identifier or keyword
        while i < self.n:
            char = self.src[i]
            nxt = self.src[i + 1] if i + 1 < self.n else ""
            if char.isspace():
                i += 1
                continue
            if char == "/" and nxt == "/":
                i = self._skip_line_comment(i)
                continue
            if char == "/" and nxt == "*":
                i = self._skip_block_comment(i)
                continue
            expression_start = last == "" or last in _EXPRESSION_START or (
                word in _EXPRESSION_KEYWORDS and last == word[-1]
            )
            if char in "'\"":
                i = self._string(i)
                last, word = '"', ""
                continue
            if char == "`":
                i = self._template(i)
                last, word = "`", ""
                continue
            if char == "/" and expression_start:
                i = self._regex(i)
                last, word = "/", ""
                continue
            if (
                char == "<"
                and self.jsx
                and expression_start
                and (nxt.isalpha() or nxt == ">")
                and not _TYPE_PARAMETERS.match(self.src, i)
            ):
                i = self._jsx_element(i)
                last, word = ")", ""  # a JSX element ends an operand
                continue
            if _is_ident_char(char):
                j = i
                while j < self.n and _is_ident_char(self.src[j]):
                    j += 1
                word = self.src[i:j]
                last = word[-1]
                i = j
                continue
            if char == "{":
                depth += 1
            elif char == "}":
                if depth == 0 and closing == "}":
                    return i + 1
                depth = max(0, depth - 1)
            last, word = char, ""
            i += 1
        return i

    # -- JSX ----------------------------------------------------------------

    def _jsx_tag(self, i: int) -> tuple[int, str]:
        """Read a tag starting at ``<``; return (index after it, tag kind).

        The kind is "open", "close" or "self".
        """
        j = i + 1
        kind = "open"
        if j < self.n and self.src[j] == "/":
            kind = "close"
            j += 1
        while j < self.n:
            char = self.src[j]
            nxt = self.src[j + 1] if j + 1 < self.n else ""
            if char in "'\"":
                j = self._string(j, kind="attribute")
                continue
            if char == "{":
                j = self._code(j + 1, closing="}")
                continue
            if char == "/" and nxt == ">":
                return j + 2, "self"
            if char == ">":
                return j + 1, kind
            j += 1
        return j, kind

    def _jsx_element(self, i: int) -> int:
        """Read a JSX element (or fragment) and its children."""
        j, kind = self._jsx_tag(i)
        if kind != "open":
            return j
        depth = 1
        text_start = j
        while j < self.n and depth:
            char = self.src[j]
            if char in "{<":
                self._jsx_text(text_start, j)
                if char == "{":
                    j = self._code(j + 1, closing="}")
                else:
                    j, kind = self._jsx_tag(j)
                    if kind == "open":
                        depth += 1
                    elif kind == "close":
                        depth -= 1
                text_start = j
                continue
            j += 1
        if depth:
            self._jsx_text(text_start, j)
        return j

    def _jsx_text(self, start: int, end: int) -> None:
        raw = self.src[start:end]
        stripped = raw.lstrip()
        if stripped.strip():
            self.out.append(TextSegment(stripped.rstrip(), start + len(raw) - len(stripped), "jsx"))


def _lex(source: str, jsx: bool) -> _Lexer:
    lexer = _Lexer(source, jsx=jsx)
    try:
        lexer._code(0)
    except RecursionError:
        # Pathologically nested input: keep what was read so far.
        pass
    return lexer


def iter_text_segments(source: str, *, jsx: bool = True) -> Iterator[TextSegment]:
    """Yield every user-visible text segment of a JS/JSX source, in order.

    Pass ``jsx=False`` (see ``allows_jsx``) for a ``.ts`` file, where ``<`` never
    opens an element.
    """
    yield from sorted(_lex(source, jsx).out, key=lambda segment: segment.offset)


def comment_spans(source: str, *, jsx: bool = True) -> list[tuple[int, int]]:
    """``(start, end)`` offsets of every comment, in order.

    JSX text and string literals are not comments, so a URL such as
    ``https://example.com`` written in either never starts one.
    """
    return sorted(_lex(source, jsx).comments)
