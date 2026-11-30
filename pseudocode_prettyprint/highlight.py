"""Shared syntax-highlighting rules for the RTF and desktop renderers.

Keeping the classification in one place means the GUI preview and the
exported RTF document always agree about which token gets which style.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from pseudocode_prettyprint.constants import Colour
from pseudocode_prettyprint.tokeniser import Token, TokenKind, is_keyword

# identifiers introduced by these keywords are callable/type names.  This is
# a small declaration-aware symbol table, not a capitalisation heuristic
_DECLARATION_KEYWORDS = frozenset(
    {
        "PROCEDURE",
        "FUNCTION",
        "TYPE",
        "CLASS",
        "NEW",
        "INHERITS",
    }
)


@dataclass(frozen=True, slots=True)
class HighlightedToken:
    """One token together with the style it should be rendered in."""

    token: Token
    colour: Colour | None
    bold: bool

    @property
    def text(self) -> str:
        """The original token text."""
        return self.token.text

    @property
    def kind(self) -> TokenKind:
        """The token kind."""
        return self.token.kind


def _next_non_ws_indices(tokens: Sequence[Token]) -> list[int | None]:
    """For each token, the index of the next non-whitespace token (or None)."""
    nextIndices: list[int | None] = [None] * len(tokens)
    nextIndex: int | None = None
    for index in range(len(tokens) - 1, -1, -1):
        nextIndices[index] = nextIndex
        if tokens[index].kind is not TokenKind.WS:
            nextIndex = index
    return nextIndices


def _find_callables(
    tokens: Sequence[Token],
    next_non_ws: Sequence[int | None],
) -> frozenset[str]:
    """Collect case-folded names introduced by declaration keywords."""
    callables: set[str] = set()
    for index, token in enumerate(tokens):
        if (
            token.kind is TokenKind.IDENT
            and token.text.upper() in _DECLARATION_KEYWORDS
        ):
            nextIndex = next_non_ws[index]
            if nextIndex is not None:
                nextToken = tokens[nextIndex]
                if nextToken.kind is TokenKind.IDENT:
                    callables.add(nextToken.text.casefold())
    return frozenset(callables)


def highlight_tokens(tokens: Sequence[Token]) -> tuple[HighlightedToken, ...]:
    """Classify every token for syntax highlighting.

    Whitespace keeps ``colour=None`` so a renderer can let it inherit the
    surrounding colour (RTF) or use its own default (GUI).
    """

    next_non_ws = _next_non_ws_indices(tokens)
    callables = _find_callables(tokens, next_non_ws)

    afterDot = False
    afterCallKw = False
    afterImport = False
    highlighted: list[HighlightedToken] = []

    for index, token in enumerate(tokens):
        kind = token.kind
        text = token.text
        colour: Colour | None
        bold = False

        if kind is TokenKind.WS:
            # a dot cannot continue a member chain across whitespace, and
            # reset call and import handling at the end of the line
            afterDot = False
            if "\n" in text:
                afterCallKw = False
                afterImport = False
            highlighted.append(HighlightedToken(token, None, False))
            continue

        if kind is TokenKind.COMMENT:
            colour = Colour.COMMENT
            afterDot = afterCallKw = afterImport = False
        elif kind is TokenKind.STRING:
            colour = Colour.STRING
            afterDot = afterCallKw = afterImport = False
        elif kind is TokenKind.IDENT:
            upper = text.upper()
            if is_keyword(text):
                colour = Colour.KEYWORD
                bold = True
                afterCallKw = upper == "CALL"
                afterImport = upper == "IMPORT"
                afterDot = False
            elif afterImport:
                colour = Colour.BLACK
                afterDot = afterCallKw = afterImport = False
            elif afterDot:
                colour = Colour.MEMBER
                afterDot = afterCallKw = afterImport = False
            else:
                nextIndex = next_non_ws[index]
                nextToken = tokens[nextIndex] if nextIndex is not None else None
                looksCallable = (
                    afterCallKw
                    or text.casefold() in callables
                    or (
                        nextToken is not None
                        and nextToken.kind is TokenKind.OP
                        and nextToken.text == "("
                    )
                )
                colour = Colour.CALLABLE if looksCallable else Colour.BLACK
                bold = looksCallable
                afterDot = afterCallKw = afterImport = False
        elif kind is TokenKind.NUMBER:
            # a number immediately after an operator dot is an index
            # (array.0).  A leading-decimal literal (.5) is one number token
            # and therefore never reaches this branch with after_dot set
            colour = Colour.INDEX if afterDot else Colour.BLACK
            afterDot = afterCallKw = afterImport = False
        elif kind is TokenKind.OP and text == ".":
            colour = Colour.BLACK
            afterDot = True
            afterCallKw = False
            afterImport = False
        else:
            # operators, punctuation and anything unrecognised
            colour = Colour.BLACK
            afterDot = afterCallKw = afterImport = False

        highlighted.append(HighlightedToken(token, colour, bold))

    return tuple(highlighted)
