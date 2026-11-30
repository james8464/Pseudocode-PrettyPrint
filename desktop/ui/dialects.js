function wordSet(words) {
  return new Set(words.trim().split(/\s+/));
}

// the presets describe highlighting, so they do not reject valid student variants
export const dialects = {
  cambridge: {
    name: "Cambridge",
    keywords: wordSet(`
      AND APPEND ARRAY ASC BOOLEAN BYREF BYVAL CALL CASE OF CHAR CHR CLASS CLOSEFILE
      CONSTANT DATE DECLARE DIV ELSE ENDCASE ENDCLASS ENDFUNCTION ENDIF ENDPROCEDURE
      ENDTYPE ENDWHILE EOF FALSE FOR TO STEP FUNCTION GETRECORD IF INHERITS IMPORT
      INPUT INT INTEGER IS_NUM LCASE LEFT LENGTH MID MOD NEXT NEW NOT NUM_TO_STR
      OPENFILE OR OTHERWISE OUTPUT PRINT PROCEDURE PRIVATE PUBLIC PUTRECORD RAND
      READ READFILE REAL REPEAT RETURN RETURNS RIGHT SEEK STRING STR_TO_NUM SUPER
      THEN TRUE TYPE UCASE UNTIL WHILE WRITE WRITEFILE
    `),
    declarations: wordSet("PROCEDURE FUNCTION TYPE CLASS NEW INHERITS"),
    example: `// Sum the numbers from 1 to 5
total ← 0
FOR number ← 1 TO 5
    total ← total + number
NEXT number
OUTPUT "Total: ", total`,
  },
  ocr: {
    name: "OCR",
    keywords: wordSet(`
      AND ARRAY ASC BOOL CASE CHR CONST DEFAULT DIV DO ELSE ELSEIF ENDFUNCTION
      ENDIF ENDPROCEDURE ENDSWITCH ENDWHILE FALSE FLOAT FOR FUNCTION GLOBAL IF
      INPUT INT MOD NEWFILE NEXT NOT OPEN OR PRINT PROCEDURE RANDOM RETURN STEP
      STR SWITCH THEN TO TRUE UNTIL WHILE
    `),
    declarations: wordSet("FUNCTION PROCEDURE"),
    example: `// Sum the numbers from 1 to 5
total = 0
for number = 1 to 5
    total = total + number
next number
print(total)`,
  },
  aqa: {
    name: "AQA",
    keywords: wordSet(`
      AND CASE DIV ELSE ENDCASE ENDFOR ENDIF ENDRECORD ENDSUBROUTINE ENDWHILE FALSE
      FOR IF INPUT LEN MOD NOT OR OTHERWISE OUTPUT RANDOM_INT RECORD REPEAT RETURN
      STEP SUBROUTINE THEN TO TRUE UNTIL WHILE
    `),
    declarations: wordSet("SUBROUTINE RECORD"),
    example: `# Sum the numbers from 1 to 5
total ← 0
FOR number ← 1 TO 5
    total ← total + number
ENDFOR
OUTPUT total`,
  },
  general: {
    name: "General",
    keywords: new Set(),
    declarations: new Set(),
    example: "",
  },
};

export const roles = ["keyword", "callable", "member", "plain"];
const identifier = /^[_\p{L}][_\p{L}\p{M}\p{N}]*$/u;
const ruleLimit = 512;

export function isDialect(value) {
  return typeof value === "string" && Object.hasOwn(dialects, value);
}

export function cleanRules(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const entries = Object.entries(value).filter(([word, role]) =>
    word.length <= 128 && identifier.test(word) && roles.includes(role),
  );
  return Object.fromEntries(entries.slice(0, ruleLimit));
}

export function readableRules(rules) {
  return roles.map(role => {
    const words = Object.keys(rules).filter(word => rules[word] === role);
    return `${role}: ${words.sort().join(", ")}`;
  }).join("\n");
}

export function parseRules(text) {
  const entries = new Map();
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    if (!rawLine.trim()) continue;

    const match = /^\s*(keyword|callable|member|plain):\s*(.*)$/.exec(rawLine);
    if (!match) {
      throw new Error(`Line ${index + 1} needs a role followed by a colon.`);
    }

    const [, role, list] = match;
    for (const word of list.split(/[,\s]+/).filter(Boolean)) {
      if (word.length > 128 || !identifier.test(word)) {
        throw new Error(`Line ${index + 1} contains an invalid identifier.`);
      }

      if (entries.has(word) && entries.get(word) !== role) {
        throw new Error(`${word} appears under more than one role.`);
      }

      entries.set(word, role);
      if (entries.size > ruleLimit) {
        throw new Error(`A rule set can contain up to ${ruleLimit} identifiers.`);
      }
    }
  }

  return Object.fromEntries(entries);
}

export function decodeRuleFile(text) {
  const profile = JSON.parse(text);
  if (profile?.version !== 1 || typeof profile.name !== "string" ||
      !profile.name.trim() || profile.name.trim().length > 60 || !isDialect(profile.base) ||
      !profile.rules || typeof profile.rules !== "object" || Array.isArray(profile.rules)) {
    throw new Error("Choose a valid PrettyPrint rule file.");
  }
  const rules = cleanRules(profile.rules);
  if (Object.keys(rules).length !== Object.keys(profile.rules).length) {
    throw new Error("The file contains invalid or too many rules.");
  }
  return { name: profile.name.trim(), base: profile.base, rules };
}
