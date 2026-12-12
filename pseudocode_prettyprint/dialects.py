"""Local syntax conventions for the desktop editor."""

import re
from dataclasses import dataclass

from pseudocode_prettyprint.constants import KEYWORDS
from pseudocode_prettyprint.tokeniser import Token, TokeniseResult, TokenKind, tokenise

_FLEXIBLE = re.compile(
    r"""(?P<comment>//[^\n]*|\#[^\n]*|/\*[\s\S]*?\*/)
    | (?P<string>“[^”\n]*”|"[^"\\\n]*(?:\\.[^"\\\n]*)*"|'[^'\\\n]*(?:\\.[^'\\\n]*)*')
    | (?P<number>\d+(?:\.\d+)?)
    | (?P<ident>[^\W\d]\w*)
    | (?P<ws>\s+)
    | (?P<op>.)""",
    re.VERBOSE,
)


@dataclass(frozen=True, slots=True)
class Dialect:
    keywords: frozenset[str]
    declarations: frozenset[str]
    example: str

    def parse(self, source: str) -> TokeniseResult:
        # keep the original diagnostics for Cambridge documents
        if self is CAMBRIDGE:
            return tokenise(source)
        tokens = tuple(
            Token(TokenKind(match.lastgroup), match.group())
            for match in _FLEXIBLE.finditer(source)
        )
        return TokeniseResult(tokens, ())


def _words(text: str) -> frozenset[str]:
    return frozenset(text.split())


CAMBRIDGE = Dialect(
    KEYWORDS,
    _words("PROCEDURE FUNCTION TYPE CLASS NEW INHERITS"),
    """// Pseudocode PrettyPrint example
DECLARE total : INTEGER
DECLARE names : ARRAY[1:3] OF STRING

PROCEDURE Greet(name : STRING)
    OUTPUT "Hello, " & name
ENDPROCEDURE

names[1] ← "Ada"
names[2] ← "Alan"
names[3] ← "Grace"

total ← 0
FOR i ← 1 TO 3
    CALL Greet(names[i])
    total ← total + LENGTH(names[i])
NEXT i

OUTPUT "Total characters: ", total
""",
)

DIALECTS = {
    "Cambridge": CAMBRIDGE,
    "OCR": Dialect(
        _words("""
      AND ARRAY ASC BOOL CASE CHR CONST DEFAULT DIV DO ELSE ELSEIF ENDFUNCTION
      ENDIF ENDPROCEDURE ENDSWITCH ENDWHILE FALSE FLOAT FOR FUNCTION GLOBAL IF
      INPUT INT MOD NEWFILE NEXT NOT OPEN OR PRINT PROCEDURE RANDOM RETURN STEP
      STR SWITCH THEN TO TRUE UNTIL WHILE
    """),
        _words("FUNCTION PROCEDURE"),
        """// Sum the numbers from 1 to 5
total = 0
for number = 1 to 5
    total = total + number
next number
print(total)
""",
    ),
    "AQA": Dialect(
        _words("""
      AND CASE DIV ELSE ENDCASE ENDFOR ENDIF ENDRECORD ENDSUBROUTINE ENDWHILE FALSE
      FOR IF INPUT LEN MOD NOT OR OTHERWISE OUTPUT RANDOM_INT RECORD REPEAT RETURN
      STEP SUBROUTINE THEN TO TRUE UNTIL WHILE
    """),
        _words("SUBROUTINE RECORD"),
        """# Sum the numbers from 1 to 5
total ← 0
FOR number ← 1 TO 5
    total ← total + number
ENDFOR
OUTPUT total
""",
    ),
    "AP CSP": Dialect(
        _words("""
      AND APPEND CAN_MOVE DISPLAY EACH ELSE FALSE FOR IF IN INPUT INSERT LENGTH
      MOD MOVE_FORWARD NOT OR PROCEDURE RANDOM REMOVE REPEAT RETURN ROTATE_LEFT
      ROTATE_RIGHT TIMES TRUE UNTIL
    """),
        _words("PROCEDURE"),
        """numbers ← [1, 2, 3, 4, 5]
total ← 0
FOR EACH number IN numbers
{
    total ← total + number
}
DISPLAY(total)
""",
    ),
    "IB": Dialect(
        _words("""
      AND DIV ELSE END FALSE FROM IF INPUT LOOP MOD NOT OR OUTPUT RETURN THEN
      TO TRUE UNTIL WHILE
    """),
        frozenset(),
        """TOTAL = 0
loop NUMBER from 1 to 5
    TOTAL = TOTAL + NUMBER
end loop
output TOTAL
""",
    ),
    "Structured English": Dialect(
        _words("""
      AND BEGIN CALL CASE COMPUTE DISPLAY DO ELSE END ENDCASE ENDFOR ENDIF
      ENDWHILE FALSE FOR FROM FUNCTION GET IF IN INPUT NOT OF OR OTHERWISE
      OUTPUT PERFORM PRINT PROCEDURE READ REPEAT RETURN SET START STEP STOP
      THEN TO TRUE UNTIL WHEN WHILE WRITE
    """),
        _words("FUNCTION PROCEDURE"),
        """BEGIN
    SET total TO 0
    FOR number FROM 1 TO 5
        SET total TO total + number
    END FOR
    DISPLAY total
END
""",
    ),
}
