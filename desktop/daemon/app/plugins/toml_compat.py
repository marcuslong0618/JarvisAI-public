"""Zero-dependency TOML loader compatible with Python 3.9+ (uses tomllib on 3.11+).

Supports the TOML subset used by ``~/.codex/config.toml`` and ``agents/*.toml``:
- Tables: ``[section]``, ``[a.b]``, ``[a."quoted.key"]``
- Key-value pairs: bare and quoted keys
- Strings: basic ``"..."``, literal ``'...'``, multiline ``\"\"\"...\"\"\"`` and ``'''...'''``
- Numbers (int, float), booleans (``true`` / ``false``)
- Arrays (including multiline arrays)
- Inline tables ``{ k = "v", n = 1 }``
- Comments starting with ``#``
"""
from __future__ import annotations

from typing import Any, Dict, List, Tuple


def loads_toml(text: str) -> Dict[str, Any]:
    """Parse TOML text into a nested Python dictionary."""
    try:
        import tomllib  # type: ignore[import-not-found]

        return tomllib.loads(text)
    except ModuleNotFoundError:
        pass
    try:
        import tomli  # type: ignore[import-not-found]

        return tomli.loads(text)
    except ModuleNotFoundError:
        pass
    return _SimpleTomlParser(text).parse()


class TomlParseError(ValueError):
    """Raised when TOML syntax is invalid."""


class _SimpleTomlParser:
    def __init__(self, text: str) -> None:
        self.text = text.replace("\r\n", "\n").replace("\r", "\n")
        self.n = len(self.text)
        self.pos = 0
        self.root: Dict[str, Any] = {}
        self.current: Dict[str, Any] = self.root

    def parse(self) -> Dict[str, Any]:
        while self.pos < self.n:
            self._skip_ws_and_comments(include_newlines=True)
            if self.pos >= self.n:
                break
            ch = self.text[self.pos]
            if ch == "[":
                self._parse_table_header()
            else:
                key, val = self._parse_key_value()
                self._assign_dotted_key(self.current, key, val)
            self._skip_ws_and_comments(include_newlines=False)
            if self.pos < self.n and self.text[self.pos] == "\n":
                self.pos += 1
        return self.root

    def _skip_ws_and_comments(self, *, include_newlines: bool) -> None:
        while self.pos < self.n:
            ch = self.text[self.pos]
            if ch in (" ", "\t") or (include_newlines and ch == "\n"):
                self.pos += 1
            elif ch == "#":
                while self.pos < self.n and self.text[self.pos] != "\n":
                    self.pos += 1
            else:
                break

    def _parse_table_header(self) -> None:
        self.pos += 1  # consume '['
        is_array = False
        if self.pos < self.n and self.text[self.pos] == "[":
            is_array = True
            self.pos += 1
        keys = self._parse_key_path()
        self._skip_ws_and_comments(include_newlines=False)
        if is_array:
            if self.text[self.pos : self.pos + 2] != "]]":
                raise TomlParseError("Expected ']]' to close array table header")
            self.pos += 2
            node = self._ensure_path(self.root, keys[:-1])
            lst = node.setdefault(keys[-1], [])
            if not isinstance(lst, list):
                raise TomlParseError(f"Key '{keys[-1]}' is not an array table")
            entry: Dict[str, Any] = {}
            lst.append(entry)
            self.current = entry
        else:
            if self.pos >= self.n or self.text[self.pos] != "]":
                raise TomlParseError("Expected ']' to close table header")
            self.pos += 1
            self.current = self._ensure_path(self.root, keys)

    def _ensure_path(self, base: Dict[str, Any], keys: List[str]) -> Dict[str, Any]:
        node = base
        for key in keys:
            existing = node.get(key)
            if existing is None:
                nxt: Dict[str, Any] = {}
                node[key] = nxt
                node = nxt
            elif isinstance(existing, dict):
                node = existing
            elif isinstance(existing, list) and existing and isinstance(existing[-1], dict):
                node = existing[-1]
            else:
                raise TomlParseError(f"Cannot redefine non-table key '{key}'")
        return node

    def _assign_dotted_key(self, target: Dict[str, Any], keys: List[str], value: Any) -> None:
        node = self._ensure_path(target, keys[:-1])
        node[keys[-1]] = value

    def _parse_key_value(self) -> Tuple[List[str], Any]:
        keys = self._parse_key_path()
        self._skip_ws_and_comments(include_newlines=False)
        if self.pos >= self.n or self.text[self.pos] != "=":
            raise TomlParseError(f"Expected '=' after key {'.'.join(keys)}")
        self.pos += 1
        self._skip_ws_and_comments(include_newlines=False)
        value = self._parse_value()
        return keys, value

    def _parse_key_path(self) -> List[str]:
        keys: List[str] = []
        while True:
            self._skip_ws_and_comments(include_newlines=False)
            if self.pos >= self.n:
                raise TomlParseError("Unexpected end of input while parsing key")
            ch = self.text[self.pos]
            if ch == '"':
                keys.append(self._parse_basic_string(allow_multiline=False))
            elif ch == "'":
                keys.append(self._parse_literal_string(allow_multiline=False))
            else:
                start = self.pos
                while self.pos < self.n and (self.text[self.pos].isalnum() or self.text[self.pos] in ("_", "-")):
                    self.pos += 1
                part = self.text[start : self.pos]
                if not part:
                    raise TomlParseError(f"Invalid key character at offset {self.pos}")
                keys.append(part)
            self._skip_ws_and_comments(include_newlines=False)
            if self.pos < self.n and self.text[self.pos] == ".":
                self.pos += 1
                continue
            break
        return keys

    def _parse_value(self) -> Any:
        self._skip_ws_and_comments(include_newlines=False)
        if self.pos >= self.n:
            raise TomlParseError("Unexpected end of input while parsing value")
        ch = self.text[self.pos]
        if ch == '"':
            return self._parse_basic_string(allow_multiline=True)
        if ch == "'":
            return self._parse_literal_string(allow_multiline=True)
        if ch == "[":
            return self._parse_array()
        if ch == "{":
            return self._parse_inline_table()
        # Bare token: bool, int, float
        start = self.pos
        while self.pos < self.n and self.text[self.pos] not in (" ", "\t", "\n", "#", ",", "]", "}"):
            self.pos += 1
        token = self.text[start : self.pos]
        if token == "true":
            return True
        if token == "false":
            return False
        num_token = token.replace("_", "")
        try:
            if any(c in num_token for c in (".", "e", "E")):
                return float(num_token)
            return int(num_token, 0)
        except ValueError as exc:
            raise TomlParseError(f"Invalid TOML value: {token!r}") from exc

    def _parse_basic_string(self, *, allow_multiline: bool) -> str:
        if allow_multiline and self.text[self.pos : self.pos + 3] == '"""':
            self.pos += 3
            if self.pos < self.n and self.text[self.pos] == "\n":
                self.pos += 1
            out: List[str] = []
            while self.pos < self.n:
                if self.text[self.pos : self.pos + 3] == '"""':
                    self.pos += 3
                    return "".join(out)
                if self.text[self.pos] == "\\":
                    self.pos += 1
                    if self.pos < self.n and self.text[self.pos] == "\n":
                        self.pos += 1
                        while self.pos < self.n and self.text[self.pos] in (" ", "\t", "\n"):
                            self.pos += 1
                        continue
                    out.append(self._parse_escape())
                else:
                    out.append(self.text[self.pos])
                    self.pos += 1
            raise TomlParseError("Unterminated multiline basic string")

        self.pos += 1  # consume '"'
        out = []
        while self.pos < self.n:
            ch = self.text[self.pos]
            if ch == '"':
                self.pos += 1
                return "".join(out)
            if ch == "\\":
                self.pos += 1
                out.append(self._parse_escape())
            else:
                out.append(ch)
                self.pos += 1
        raise TomlParseError("Unterminated basic string")

    def _parse_escape(self) -> str:
        if self.pos >= self.n:
            raise TomlParseError("Unterminated escape sequence")
        esc = self.text[self.pos]
        self.pos += 1
        simple = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", '"': '"', "b": "\b", "f": "\f"}
        if esc in simple:
            return simple[esc]
        if esc == "u":
            hex_part = self.text[self.pos : self.pos + 4]
            self.pos += 4
            return chr(int(hex_part, 16))
        if esc == "U":
            hex_part = self.text[self.pos : self.pos + 8]
            self.pos += 8
            return chr(int(hex_part, 16))
        return esc

    def _parse_literal_string(self, *, allow_multiline: bool) -> str:
        if allow_multiline and self.text[self.pos : self.pos + 3] == "'''":
            self.pos += 3
            if self.pos < self.n and self.text[self.pos] == "\n":
                self.pos += 1
            end = self.text.find("'''", self.pos)
            if end == -1:
                raise TomlParseError("Unterminated multiline literal string")
            val = self.text[self.pos : end]
            self.pos = end + 3
            return val
        self.pos += 1  # consume "'"
        end = self.text.find("'", self.pos)
        if end == -1:
            raise TomlParseError("Unterminated literal string")
        val = self.text[self.pos : end]
        self.pos = end + 1
        return val

    def _parse_array(self) -> List[Any]:
        self.pos += 1  # consume '['
        items: List[Any] = []
        while self.pos < self.n:
            self._skip_ws_and_comments(include_newlines=True)
            if self.pos < self.n and self.text[self.pos] == "]":
                self.pos += 1
                return items
            items.append(self._parse_value())
            self._skip_ws_and_comments(include_newlines=True)
            if self.pos < self.n and self.text[self.pos] == ",":
                self.pos += 1
                continue
            if self.pos < self.n and self.text[self.pos] == "]":
                self.pos += 1
                return items
            raise TomlParseError("Expected ',' or ']' in array")
        raise TomlParseError("Unterminated array")

    def _parse_inline_table(self) -> Dict[str, Any]:
        self.pos += 1  # consume '{'
        tbl: Dict[str, Any] = {}
        while self.pos < self.n:
            self._skip_ws_and_comments(include_newlines=False)
            if self.pos < self.n and self.text[self.pos] == "}":
                self.pos += 1
                return tbl
            key, val = self._parse_key_value()
            self._assign_dotted_key(tbl, key, val)
            self._skip_ws_and_comments(include_newlines=False)
            if self.pos < self.n and self.text[self.pos] == ",":
                self.pos += 1
                continue
            if self.pos < self.n and self.text[self.pos] == "}":
                self.pos += 1
                return tbl
            raise TomlParseError("Expected ',' or '}' in inline table")
        raise TomlParseError("Unterminated inline table")
