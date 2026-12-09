import { useState, useRef } from "react";
import { X, Search, ChevronDown } from "lucide-react";

const MULTI_FIELDS = new Set(["awb", "orderId"]);

const FIELD_OPTIONS = [
  { value: "", label: "All fields" },
  { value: "awb", label: "AWB" },
  { value: "orderId", label: "Order ID" },
  { value: "customer", label: "Customer" },
];

interface MultiTagSearchInputProps {
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  fieldValue: string;
  onFieldChange: (field: string) => void;
  searchValue: string;
  onSearchChange: (value: string) => void;
}

export default function MultiTagSearchInput({
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  fieldValue,
  onFieldChange,
  searchValue,
  onSearchChange,
}: MultiTagSearchInputProps) {
  const [inputText, setInputText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const isMulti = MULTI_FIELDS.has(fieldValue);

  const tags = isMulti && searchValue
    ? searchValue.split(",").map((v) => v.trim()).filter(Boolean)
    : [];

  function addTags(raw: string) {
    const incoming = raw.split(/[,;\n\r\t]+/).map((v) => v.trim()).filter(Boolean);
    if (!incoming.length) return;
    const existing = new Set(tags);
    const next = [...tags, ...incoming.filter((v) => !existing.has(v))];
    onSearchChange(next.join(","));
    setInputText("");
  }

  function removeTag(index: number) {
    const next = tags.filter((_, i) => i !== index);
    onSearchChange(next.join(","));
    inputRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (inputText.trim()) addTags(inputText);
    } else if (e.key === "," && isMulti) {
      e.preventDefault();
      if (inputText.trim()) addTags(inputText);
    } else if (e.key === "Backspace" && inputText === "" && tags.length > 0) {
      removeTag(tags.length - 1);
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    if (!isMulti) return;
    const text = e.clipboardData.getData("text");
    if (/[,;\n\r\t]/.test(text) || text.trim().includes(" ")) {
      e.preventDefault();
      addTags(inputText + text);
    }
  }

  function handleFieldChange(newField: string) {
    onFieldChange(newField);
    onSearchChange("");
    setInputText("");
  }

  const hasValue = isMulti ? tags.length > 0 || inputText.length > 0 : Boolean(searchValue);

  return (
    <div
      className={`multi-search flex items-stretch rounded-lg border bg-background text-xs focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/40 cursor-text transition-colors ${
        hasValue ? "border-primary/40" : "border-border-light"
      } overflow-hidden ${isMulti ? "min-h-[40px]" : "h-[40px]"}`}
    >
      {/* Field selector */}
      <div className="relative flex-shrink-0 border-r border-border-light self-stretch flex items-center">
        <select
          aria-label="Search field"
          name="search-field"
          value={fieldValue}
          onChange={(e) => handleFieldChange(e.target.value)}
          className="h-full pl-2.5 pr-6 bg-transparent text-xs text-foreground focus:outline-none cursor-pointer appearance-none"
          onClick={(e) => e.stopPropagation()}
        >
          {FIELD_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 text-tertiary" />
      </div>

      {/* Input area */}
      {isMulti ? (
        <div className="flex flex-col flex-1 min-w-0 min-h-[38px]">
          {/* Scrollable tags area — capped at ~3 rows */}
          <div className="flex flex-wrap gap-1 px-2 pt-1.5 max-h-[76px] overflow-y-auto">
            {tags.map((tag, i) => (
              <span
                key={`${tag}-${i}`}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-primary/10 text-primary text-xs font-medium whitespace-nowrap max-w-[120px]"
              >
                <span className="truncate">{tag}</span>
                <button
                  type="button"
                  aria-label={`Remove ${tag}`}
                  onClick={(e) => { e.stopPropagation(); removeTag(i); }}
                  className="ml-0.5 hover:text-primary/60 leading-none shrink-0"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
          {/* Input row — always visible below tags */}
          <div className="flex items-center px-2 pb-1 pt-0.5">
            <input
              ref={inputRef}
              id={id}
              name="shipment-search"
              aria-label={ariaLabel ?? "Search shipments"}
              aria-labelledby={ariaLabelledBy}
              autoComplete="off"
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={tags.length === 0
                ? `Paste or type ${fieldValue === "awb" ? "AWB" : "Order ID"}s…`
                : `Add more… (${tags.length} added)`}
              className="flex-1 min-w-0 h-[24px] bg-transparent text-xs text-foreground placeholder:text-tertiary focus:outline-none"
            />
            {tags.length > 0 && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onSearchChange(""); setInputText(""); }}
                className="text-tertiary hover:text-foreground shrink-0 ml-1"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 flex-1 min-w-0 px-2 h-[38px] overflow-hidden">
          <Search className="w-3.5 h-3.5 text-tertiary shrink-0" />
          <input
            ref={inputRef}
              id={id}
              name="shipment-search"
              aria-label={ariaLabel ?? "Search shipments"}
              aria-labelledby={ariaLabelledBy}
              autoComplete="off"
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={fieldValue === "customer" ? "Name, email or phone…" : "Order ID, AWB, customer…"}
            className="flex-1 min-w-0 h-full bg-transparent text-xs text-foreground placeholder:text-tertiary focus:outline-none [&:not(:focus)]:text-ellipsis"
          />
          {searchValue && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={(e) => { e.stopPropagation(); onSearchChange(""); }}
              className="text-tertiary hover:text-foreground shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
