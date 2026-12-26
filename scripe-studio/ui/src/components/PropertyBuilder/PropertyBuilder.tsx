"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import {
  Plus,
  Trash2,
  GripVertical,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Link,
  Shield,
  List,
  ChevronDown,
  ChevronUp,
  Database,
  Search,
  Eye,
  Lock,
  Sliders,
  Calculator,
  Hash,
  ArrowLeftRight,
  Layers,
  Globe,
} from "lucide-react";
import { cn } from "../../lib/utils";

export type PropertyType =
  | "string"
  | "int"
  | "decimal"
  | "bool"
  | "datetime"
  | "guid"
  | "enum"
  | "FK";

export type SmartFormat =
  | "none"
  | "email"
  | "url"
  | "phone"
  | "slug"
  | "money"
  | "percentage"
  | "json"
  | "richtext"
  | "color"
  | "file";

export type UiWidgetType =
  | "auto"
  | "Input"
  | "Textarea"
  | "RichText"
  | "Select"
  | "Combobox"
  | "RadioGroup"
  | "Switch"
  | "Checkbox"
  | "DatePicker"
  | "DateTimePicker"
  | "CurrencyInput"
  | "FileUpload"
  | "ColorPicker"
  | "TagInput"
  | "Badge";

export type RelationshipType =
  | "intra-module-fk"
  | "cross-module-guid"
  | "one-to-many-collection";

export type RelationCardinality =
  | "ManyToOne"
  | "OneToOne"
  | "OneToMany"
  | "ManyToMany";

export type OnDeleteBehavior =
  | "Restrict"
  | "Cascade"
  | "SetNull"
  | "NoAction";

export interface PropertyItem {
  id: string;
  name: string;
  type: PropertyType;
  isRequired: boolean;
  maxLength?: number;
  minLength?: number;
  minValue?: number;
  maxValue?: number;
  precision?: number;
  scale?: number;
  defaultValue?: string;
  enumValues?: string[];
  fkEntity?: string;
  fkModule?: string;
  cardinality?: RelationCardinality;
  onDelete?: OnDeleteBehavior;
  fkDisplayField?: string;
  navigationName?: string;
  // Studio 2.0 & 3.0 Deep Options
  format?: SmartFormat;
  uiWidget?: UiWidgetType;
  relationshipType?: RelationshipType;
  isUnique?: boolean;
  isIndexed?: boolean;
  isEncryptedPii?: boolean;
  isSearchable?: boolean;
  isFilterable?: boolean;
  isSortable?: boolean;
  isReadOnly?: boolean;
  showInList?: boolean;
  showInForm?: boolean;
  showInDetail?: boolean;
  // Studio 3.0 Superpowers: Computed, Auto-Sequence, Validation & Grid Layout
  isComputed?: boolean;
  computedExpression?: string;
  formula?: string;
  autoSequencePattern?: string;
  regexPattern?: string;
  pattern?: string;
  isFlags?: boolean;
  greaterThanField?: string;
  validationMessage?: string;
  pinColumn?: "none" | "left" | "right";
  formColSpan?: 1 | 2;
  labelEn?: string;
  labelAr?: string;
  isExpanded?: boolean;
}

export interface WorkspaceEntityGroup {
  module: string;
  entities: string[];
}

export interface BlueprintEntityRef {
  name: string;
  properties?: { name: string; type?: string }[];
}

export interface PropertyBuilderProps {
  initialProperties?: PropertyItem[];
  onChange: (serialized: string, raw: PropertyItem[]) => void;
  availableModules?: string[];
  /** Full workspace module + entity catalog for the searchable FK combobox */
  workspaceModules?: WorkspaceEntityGroup[];
  /** Entities in the current in-flight module blueprint */
  blueprintEntities?: BlueprintEntityRef[];
  /** Name of the current entity being edited */
  currentEntityName?: string;
  /** Callback to add/sync an inverse 1:N collection on the target entity in the current blueprint */
  onAddInverseCollection?: (targetEntityName: string, inversePropName: string, sourceEntityName: string) => void;
  /** Controls whether the AggregateRoot<Guid> inherited base fields banner is displayed */
  contextMode?: "entity" | "dto-or-event";
}

const PROPERTY_TYPES: {
  value: PropertyType;
  label: string;
  icon: string;
  color: string;
}[] = [
  { value: "string", label: "String (Text)", icon: "Aa", color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
  { value: "int", label: "Integer", icon: "123", color: "text-blue-400 bg-blue-500/10 border-blue-500/20" },
  { value: "decimal", label: "Decimal", icon: "1.2", color: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" },
  { value: "bool", label: "Boolean", icon: "T/F", color: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  { value: "datetime", label: "DateTime (UTC)", icon: "📅", color: "text-purple-400 bg-purple-500/10 border-purple-500/20" },
  { value: "guid", label: "GUID (UUID)", icon: "ID", color: "text-pink-400 bg-pink-500/10 border-pink-500/20" },
  { value: "enum", label: "Enum (Choice)", icon: "🏷️", color: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20" },
  { value: "FK", label: "Foreign Key / Relation", icon: "🔗", color: "text-rose-400 bg-rose-500/10 border-rose-500/20" },
];

const SMART_FORMATS: { value: SmartFormat; label: string; appliesTo: PropertyType[] }[] = [
  { value: "none", label: "Standard (None)", appliesTo: ["string", "int", "decimal", "bool", "datetime", "guid", "enum", "FK"] },
  { value: "email", label: "Email Address (Value Object + Email Rule)", appliesTo: ["string"] },
  { value: "url", label: "URL / Endpoint", appliesTo: ["string"] },
  { value: "phone", label: "Phone Number (E.164)", appliesTo: ["string"] },
  { value: "slug", label: "URL Slug (kebab-case)", appliesTo: ["string"] },
  { value: "richtext", label: "Rich Text / Markdown", appliesTo: ["string"] },
  { value: "json", label: "JSON Payload (jsonb)", appliesTo: ["string"] },
  { value: "color", label: "Hex Color (#RRGGBB)", appliesTo: ["string"] },
  { value: "file", label: "File / Media Attachment", appliesTo: ["string", "guid"] },
  { value: "money", label: "Money / Currency (Amount)", appliesTo: ["decimal"] },
  { value: "percentage", label: "Percentage (0–100%)", appliesTo: ["decimal", "int"] },
];

const UI_WIDGETS: { value: UiWidgetType; label: string }[] = [
  { value: "auto", label: "Auto (Inferred from Type)" },
  { value: "Input", label: "@core/ui/input (Text / Number)" },
  { value: "Textarea", label: "@core/ui/textarea (Multi-line)" },
  { value: "RichText", label: "RichText Editor" },
  { value: "CurrencyInput", label: "CurrencyInput (Formatted)" },
  { value: "Select", label: "@core/ui/select (Dropdown)" },
  { value: "Combobox", label: "Searchable Combobox (Async FK)" },
  { value: "RadioGroup", label: "@core/ui/radio-group" },
  { value: "Switch", label: "@core/ui/switch (Toggle)" },
  { value: "Checkbox", label: "@core/ui/checkbox" },
  { value: "DatePicker", label: "@core/ui/date-picker" },
  { value: "DateTimePicker", label: "DateTimePicker (UTC)" },
  { value: "FileUpload", label: "Chunked FileUpload Dropzone" },
  { value: "ColorPicker", label: "Color Swatch Picker" },
  { value: "TagInput", label: "Multi-Tag Pill Input" },
  { value: "Badge", label: "@core/ui/badge (Status Pill)" },
];

const BASE_INHERITED_FIELDS = [
  { name: "Id", type: "Guid", desc: "Primary Key (AES Encrypted in API)" },
  { name: "CreatedAt", type: "DateTime", desc: "UTC Creation Timestamp" },
  { name: "CreatedBy", type: "Guid?", desc: "Creator User ID" },
  { name: "UpdatedAt", type: "DateTime?", desc: "UTC Last Modified Timestamp" },
  { name: "UpdatedBy", type: "Guid?", desc: "Last Modifier User ID" },
  { name: "IsDeleted", type: "bool", desc: "Soft-Delete Flag (Global Query Filter)" },
  { name: "DeletedAt", type: "DateTime?", desc: "UTC Soft-Delete Timestamp" },
  { name: "DeletedBy", type: "Guid?", desc: "Deleter User ID" },
  { name: "RowVersion", type: "byte[]", desc: "Optimistic Concurrency Token (409 Conflict)" },
];

const CORE_PLATFORM_ENTITIES: WorkspaceEntityGroup[] = [
  { module: "Identity", entities: ["User", "CustomerAccount", "Role", "Tenant", "Permission", "OrganizationUnit", "ApiKey"] },
  { module: "Entitlements", entities: ["Plan", "Subscription", "FeatureFlag", "QuotaLimit"] },
  { module: "Notifications", entities: ["Notification", "NotificationTemplate", "WebhookSubscription"] },
  { module: "Storage", entities: ["MediaAsset", "UploadSession", "Folder"] },
];

export const AR_DICTIONARY: Record<string, string> = {
  title: "العنوان",
  name: "الاسم",
  fullname: "الاسم الكامل",
  description: "الوصف",
  body: "المحتوى",
  text: "النص",
  notes: "ملاحظات",
  amount: "المبلغ",
  total: "الإجمالي",
  price: "السعر",
  cost: "التكلفة",
  status: "الحالة",
  email: "البريد الإلكتروني",
  phone: "رقم الهاتف",
  number: "الرقم",
  code: "الرمز",
  sku: "رمز المنتج",
  slug: "المعرف النصي",
  reference: "المرجع",
  customerid: "العميل",
  invoiceid: "الفاتورة",
  categoryid: "الفئة",
  departmentid: "القسم",
  employeeid: "الموظف",
  ticketid: "التذكرة",
  userid: "المستخدم",
  tenantid: "المستأجر",
  paidat: "تاريخ الدفع",
  days: "عدد الأيام",
  subject: "الموضوع",
  taxnumber: "الرقم الضريبي",
  nationalid: "رقم الهوية",
  isactive: "نشط",
  priority: "الأولوية",
};

export function inferArabicLabel(name: string): string {
  const key = name.trim().toLowerCase().replace(/id$/, "id");
  if (AR_DICTIONARY[key]) return AR_DICTIONARY[key];
  const baseKey = name.trim().toLowerCase().replace(/id$/, "");
  if (AR_DICTIONARY[baseKey]) return AR_DICTIONARY[baseKey];
  return `حقل ${name}`;
}

/**
 * Serializes PropertyItem[] into the CLI's extended `-p` DSL format.
 */
export function serializeProperties(properties: PropertyItem[]): string {
  return properties
    .filter((p) => p.name.trim().length > 0)
    .map((p) => {
      let typePart: string = p.type;
      if (p.type === "enum") {
        const vals =
          p.enumValues && p.enumValues.length > 0
            ? p.enumValues.join("|")
            : "Default";
        typePart = `enum(${vals})`;
      } else if (p.type === "FK") {
        typePart = `FK:${p.fkEntity || "Entity"}`;
      }

      const parts = [p.name.trim(), typePart];
      if (p.isRequired && p.type !== "bool") parts.push("required");

      if (p.type === "enum" && p.isFlags) {
        parts.push("flags");
      }

      if (p.type === "string") {
        if (p.maxLength && p.maxLength !== 200) parts.push(`max(${p.maxLength})`);
        if (p.minLength && p.minLength > 0) parts.push(`min(${p.minLength})`);
        const pat = p.regexPattern || p.pattern;
        if (pat && pat.trim().length > 0) parts.push(`regex(${pat.trim()})`);
        if (p.format && p.format !== "none") parts.push(`format(${p.format})`);
      }

      if (p.type === "int" || p.type === "decimal") {
        if (p.minValue !== undefined && !Number.isNaN(p.minValue))
          parts.push(`min(${p.minValue})`);
        if (p.maxValue !== undefined && !Number.isNaN(p.maxValue))
          parts.push(`max(${p.maxValue})`);
      }

      if (p.type === "decimal") {
        if (p.precision && p.precision !== 18) parts.push(`precision(${p.precision})`);
        if (p.scale !== undefined && p.scale !== 2) parts.push(`scale(${p.scale})`);
        if (p.format && p.format !== "none") parts.push(`format(${p.format})`);
      }

      if (p.type === "FK" && p.relationshipType === "cross-module-guid") {
        parts.push("rel(cross)");
      }

      if (p.isUnique) parts.push("unique");
      else if (p.isIndexed) parts.push("index");

      if (p.isEncryptedPii) parts.push("pii");
      if (p.isSearchable) parts.push("searchable");
      if (p.isFilterable) parts.push("filterable");
      if (p.isSortable === false) parts.push("nosort");
      else if (p.isSortable) parts.push("sortable");
      if (p.isReadOnly || p.isComputed || p.autoSequencePattern) parts.push("readonly");
      if (p.autoSequencePattern) parts.push(`seq(${p.autoSequencePattern})`);
      const formExpr = p.computedExpression || p.formula;
      if (formExpr && formExpr.trim().length > 0) parts.push(`formula(${formExpr.trim()})`);
      if (p.pinColumn && p.pinColumn !== "none") parts.push(`pin(${p.pinColumn})`);
      if (p.showInList === false) parts.push("hidelist");
      if (p.showInForm === false) parts.push("hideform");
      if (p.showInDetail === false) parts.push("hidedetail");
      if (p.uiWidget && p.uiWidget !== "auto") parts.push(`widget(${p.uiWidget})`);

      if (p.defaultValue && p.defaultValue.trim().length > 0) {
        parts.push(`default(${p.defaultValue.trim()})`);
      }

      return parts.join(":");
    })
    .join(",");
}

// ─── Rich Enum Choice Manager with [Flags] Bitwise Support ────────
function EnumChoicesManager({
  prop,
  onUpdate,
}: {
  prop: PropertyItem;
  onUpdate: (updates: Partial<PropertyItem>) => void;
}) {
  const [newChoice, setNewChoice] = useState("");
  const choices = prop.enumValues && prop.enumValues.length > 0 ? prop.enumValues : ["Draft", "Active", "Archived"];
  const isFlags = Boolean(prop.isFlags);

  // Compute powers of 2 for [Flags] or 0, 1, 2... for standard enums
  let nonNoneCount = 0;
  const choicesWithValues = choices.map((choice) => {
    let value: number;
    if (isFlags) {
      if (choice.toLowerCase() === "none") {
        value = 0;
      } else {
        value = 1 << nonNoneCount;
        nonNoneCount++;
      }
    } else {
      value = nonNoneCount;
      nonNoneCount++;
    }
    return { name: choice, value };
  });

  const handleAddChoice = () => {
    const trimmed = newChoice.trim();
    if (!trimmed) return;
    if (choices.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setNewChoice("");
      return;
    }
    const next = [...choices, trimmed];
    onUpdate({ enumValues: next });
    setNewChoice("");
  };

  const handleRemoveChoice = (idxToRemove: number) => {
    const next = choices.filter((_, idx) => idx !== idxToRemove);
    onUpdate({ enumValues: next.length > 0 ? next : ["Default"] });
  };

  const handleToggleFlags = () => {
    onUpdate({ isFlags: !isFlags });
  };

  const handleAddNone = () => {
    if (!choices.some((c) => c.toLowerCase() === "none")) {
      onUpdate({ enumValues: ["None", ...choices] });
    }
  };

  return (
    <div className="w-full space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <List className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="text-[11px] font-semibold text-[rgb(var(--text-secondary))]">
            Enum Choices ({choices.length}):
          </span>
          <button
            type="button"
            onClick={handleToggleFlags}
            className={cn(
              "px-2 py-0.5 rounded text-[10px] font-mono border transition-all cursor-pointer flex items-center gap-1",
              isFlags
                ? "bg-indigo-500/25 text-indigo-300 border-indigo-500/50 shadow-sm shadow-indigo-500/20"
                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
            )}
            title="Toggle between single-choice enum (0, 1, 2...) and bitwise [Flags] multi-choice enum (1, 2, 4, 8... with None = 0)"
          >
            {isFlags ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
                [Flags] Multi-Choice (Bitwise)
              </>
            ) : (
              "Single Choice (Sequential 0, 1, 2...)"
            )}
          </button>
        </div>

        {isFlags && !choices.some((c) => c.toLowerCase() === "none") && (
          <button
            type="button"
            onClick={handleAddNone}
            className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 transition-colors cursor-pointer"
            title="Add standard 'None = 0' choice for bitmask enums"
          >
            + Add None (0)
          </button>
        )}
      </div>

      {/* Choice Chips List with Values & Remove buttons */}
      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] min-h-[38px]">
        {choicesWithValues.map(({ name, value }, idx) => (
          <span
            key={name + idx}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-indigo-500/15 border border-indigo-500/30 text-indigo-200"
          >
            <span>{name}</span>
            <span className="text-[10px] px-1 py-0.2 rounded bg-indigo-500/20 text-indigo-300 font-semibold">
              = {value}
            </span>
            <button
              type="button"
              onClick={() => handleRemoveChoice(idx)}
              className="text-indigo-400 hover:text-red-400 transition-colors ml-0.5 cursor-pointer text-xs leading-none"
              title={`Remove ${name}`}
            >
              ×
            </button>
          </span>
        ))}

        {/* Quick Add Input inside the chip container */}
        <div className="inline-flex items-center gap-1 ml-auto">
          <input
            type="text"
            value={newChoice}
            placeholder="+ Add choice (e.g. Suspended)..."
            onChange={(e) => setNewChoice(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddChoice();
              }
            }}
            className="w-44 px-2 py-0.5 rounded bg-black/30 border border-indigo-500/20 text-[11px] font-mono text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]"
          />
          <button
            type="button"
            onClick={handleAddChoice}
            disabled={!newChoice.trim()}
            className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-500 text-white hover:bg-indigo-600 disabled:opacity-40 transition-colors cursor-pointer"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Searchable Grouped Entity Combobox for Foreign Keys ─────────
function EntityRelationCombobox({
  prop,
  currentEntityName,
  blueprintEntities,
  workspaceModules,
  availableModules,
  onSelectTarget,
}: {
  prop: PropertyItem;
  currentEntityName?: string;
  blueprintEntities?: BlueprintEntityRef[];
  workspaceModules?: WorkspaceEntityGroup[];
  availableModules?: string[];
  onSelectTarget: (selection: {
    fkEntity: string;
    fkModule?: string;
    relationshipType: RelationshipType;
    fkDisplayField?: string;
    navigationName?: string;
    suggestedPropName?: string;
  }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Group 1: Entities in the current blueprint / module
  const intraEntities = useMemo(() => {
    const list = blueprintEntities ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((e) => e.name && (!q || e.name.toLowerCase().includes(q)));
  }, [blueprintEntities, query]);

  // Group 2: Cross-module entities across the workspace + core platform modules
  const crossGroups = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const g of CORE_PLATFORM_ENTITIES) {
      map.set(g.module, new Set(g.entities));
    }
    if (workspaceModules) {
      for (const m of workspaceModules) {
        const set = map.get(m.module) ?? new Set<string>();
        for (const e of m.entities ?? []) set.add(e);
        if (set.size === 0) set.add(`${m.module}Item`);
        map.set(m.module, set);
      }
    }
    if (availableModules) {
      for (const mName of availableModules) {
        if (!map.has(mName)) {
          map.set(mName, new Set([`${mName.replace(/s$/, "")}`]));
        }
      }
    }
    const q = query.trim().toLowerCase();
    const out: { module: string; entities: string[] }[] = [];
    for (const [modName, entSet] of map.entries()) {
      const ents = Array.from(entSet).filter(
        (en) => !q || `${modName}.${en}`.toLowerCase().includes(q)
      );
      if (ents.length > 0) out.push({ module: modName, entities: ents });
    }
    return out;
  }, [workspaceModules, availableModules, query]);

  const inferDisplayField = (targetName: string): string => {
    const found = blueprintEntities?.find((e) => e.name === targetName);
    if (found?.properties?.length) {
      const preferred = ["Name", "FullName", "Title", "Email", "Number", "Code", "Sku", "Subject"];
      for (const pref of preferred) {
        const match = found.properties.find((p) => p.name.toLowerCase() === pref.toLowerCase());
        if (match) return match.name;
      }
      const firstStr = found.properties.find((p) => !p.type || p.type === "string");
      if (firstStr) return firstStr.name;
    }
    if (/user|employee|customer|contact/i.test(targetName)) return "Email";
    if (/invoice|order|ticket/i.test(targetName)) return "Number";
    return "Name";
  };

  const isGenericPropName = !prop.name || /^Prop\d+$/i.test(prop.name) || prop.name === "EntityId";

  const currentDisplay = prop.fkEntity
    ? prop.fkModule && prop.relationshipType === "cross-module-guid"
      ? `${prop.fkModule}.${prop.fkEntity}`
      : prop.fkEntity
    : "Select Target Entity...";

  return (
    <div ref={ref} className="relative flex-1 min-w-[200px]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-all cursor-pointer",
          open
            ? "bg-rose-500/15 border-rose-500 text-rose-200 ring-1 ring-rose-500/30"
            : prop.fkEntity
            ? "bg-rose-500/10 border-rose-500/30 text-rose-200 hover:border-rose-500/50"
            : "bg-amber-500/10 border-amber-500/40 text-amber-300"
        )}
      >
        <span className="flex items-center gap-1.5 truncate">
          <Link className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span className="font-mono font-semibold truncate">{currentDisplay}</span>
          {prop.fkEntity && (
            <span
              className={cn(
                "text-[9px] px-1.5 py-0.2 rounded font-sans font-medium shrink-0",
                prop.relationshipType === "cross-module-guid"
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
              )}
            >
              {prop.relationshipType === "cross-module-guid" ? "Cross-Mod GUID" : "Physical FK"}
            </span>
          )}
        </span>
        <ChevronDown className={cn("w-3.5 h-3.5 text-rose-300 shrink-0 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute z-50 mt-1.5 left-0 w-[340px] sm:w-[420px] rounded-xl border border-rose-500/30 bg-[rgb(var(--surface-base))] shadow-2xl p-3 space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[rgb(var(--text-muted))] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search entities (e.g. Identity.CustomerAccount)..."
              autoFocus
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))] outline-none focus:border-rose-500"
            />
          </div>

          <div className="max-h-64 overflow-y-auto space-y-3 pr-1">
            {/* Group 1: Current Module Blueprint Entities */}
            {intraEntities.length > 0 && (
              <div>
                <div className="flex items-center justify-between px-1.5 mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                    <Layers className="w-3 h-3" /> Current Module Blueprint (Physical FK)
                  </span>
                  <span className="text-[9px] text-[rgb(var(--text-muted))]">.HasOne().WithMany()</span>
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {intraEntities.map((ent) => {
                    const isSelf = ent.name === currentEntityName;
                    const isSelected = prop.fkEntity === ent.name && prop.relationshipType !== "cross-module-guid";
                    const disp = inferDisplayField(ent.name);
                    return (
                      <button
                        key={`intra-${ent.name}`}
                        type="button"
                        onClick={() => {
                          onSelectTarget({
                            fkEntity: ent.name,
                            fkModule: "",
                            relationshipType: "intra-module-fk",
                            fkDisplayField: disp,
                            navigationName: isSelf ? `Parent${ent.name}` : ent.name,
                            suggestedPropName: isGenericPropName
                              ? isSelf
                                ? `Parent${ent.name}Id`
                                : `${ent.name}Id`
                              : undefined,
                          });
                          setOpen(false);
                        }}
                        className={cn(
                          "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs transition-all cursor-pointer border",
                          isSelected
                            ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-200"
                            : "bg-[rgb(var(--surface-elevated))] border-transparent hover:border-emerald-500/30 text-[rgb(var(--text-primary))]"
                        )}
                      >
                        <span className="flex items-center gap-2 font-mono font-semibold">
                          <span>{ent.name}</span>
                          {isSelf && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 font-sans">
                              Self-Hierarchy
                            </span>
                          )}
                        </span>
                        <span className="text-[10px] text-[rgb(var(--text-muted))] font-mono">
                          Display: {disp}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Group 2: Cross-Module Entities */}
            {crossGroups.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1">
                    <Globe className="w-3 h-3" /> Cross-Module Entities (Logical Guid)
                  </span>
                  <span className="text-[9px] text-[rgb(var(--text-muted))]">Zero physical FK</span>
                </div>
                {crossGroups.map((group) => (
                  <div key={group.module} className="rounded-lg bg-black/20 p-2 border border-[rgb(var(--border-subtle))]">
                    <div className="text-[10px] font-semibold text-[rgb(var(--text-secondary))] mb-1 px-1">
                      {group.module} Module
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.entities.map((entName) => {
                        const isSelected =
                          prop.fkEntity === entName &&
                          prop.fkModule === group.module &&
                          prop.relationshipType === "cross-module-guid";
                        return (
                          <button
                            key={`${group.module}.${entName}`}
                            type="button"
                            onClick={() => {
                              onSelectTarget({
                                fkEntity: entName,
                                fkModule: group.module,
                                relationshipType: "cross-module-guid",
                                fkDisplayField: inferDisplayField(entName),
                                navigationName: entName,
                                suggestedPropName: isGenericPropName ? `${entName}Id` : undefined,
                              });
                              setOpen(false);
                            }}
                            className={cn(
                              "px-2 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer flex items-center gap-1",
                              isSelected
                                ? "bg-amber-500/20 border-amber-500/50 text-amber-200"
                                : "bg-[rgb(var(--surface-base))] border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:border-amber-500/40 hover:text-amber-200"
                            )}
                          >
                            <span className="opacity-60">{group.module}.</span>
                            <span className="font-bold">{entName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Group 3: Custom Entity Fallback */}
            {query.trim() && /^[A-Za-z][A-Za-z0-9]*$/.test(query.trim()) && (
              <div className="pt-1 border-t border-[rgb(var(--border-subtle))]">
                <button
                  type="button"
                  onClick={() => {
                    const clean = query.trim().charAt(0).toUpperCase() + query.trim().slice(1);
                    onSelectTarget({
                      fkEntity: clean,
                      fkModule: "",
                      relationshipType: "intra-module-fk",
                      fkDisplayField: "Name",
                      navigationName: clean,
                      suggestedPropName: isGenericPropName ? `${clean}Id` : undefined,
                    });
                    setOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-violet-500/15 border border-violet-500/30 text-violet-200 text-xs font-mono text-left hover:bg-violet-500/25 cursor-pointer"
                >
                  + Use custom target entity &quot;{query.trim().charAt(0).toUpperCase() + query.trim().slice(1)}&quot;
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function PropertyBuilder({
  initialProperties,
  onChange,
  availableModules = ["Identity", "Entitlements"],
  workspaceModules,
  blueprintEntities,
  currentEntityName,
  onAddInverseCollection,
  contextMode = "entity",
}: PropertyBuilderProps) {
  const [properties, setProperties] = useState<PropertyItem[]>(() => {
    if (initialProperties && initialProperties.length > 0) {
      return initialProperties;
    }
    return [
      {
        id: "prop-1",
        name: "Title",
        type: "string",
        isRequired: true,
        maxLength: 200,
        format: "none",
        uiWidget: "Input",
        isSearchable: true,
        isSortable: true,
        showInList: true,
        showInForm: true,
        showInDetail: true,
      },
      {
        id: "prop-2",
        name: "Amount",
        type: "decimal",
        isRequired: true,
        minValue: 0,
        precision: 18,
        scale: 2,
        format: "money",
        uiWidget: "CurrencyInput",
        isSortable: true,
        showInList: true,
        showInForm: true,
        showInDetail: true,
      },
      {
        id: "prop-3",
        name: "Status",
        type: "enum",
        isRequired: true,
        enumValues: ["Draft", "Active", "Completed", "Archived"],
        defaultValue: "Draft",
        uiWidget: "Badge",
        isFilterable: true,
        isSortable: true,
        isIndexed: true,
        showInList: true,
        showInForm: true,
        showInDetail: true,
      },
    ];
  });

  const [showInherited, setShowInherited] = useState(false);

  // Sync when parent passes new initialProperties (e.g., switching entity tabs or presets)
  useEffect(() => {
    if (initialProperties && initialProperties.length > 0) {
      setProperties(initialProperties);
    }
  }, [initialProperties]);

  // Emit serialized string on mount so parent forms (e.g. /generators) immediately have valid default properties
  const didMountEmit = useRef(false);
  useEffect(() => {
    if (!didMountEmit.current) {
      didMountEmit.current = true;
      onChange(serializeProperties(properties), properties);
    }
  }, [onChange, properties]);

  const emitChange = (next: PropertyItem[]) => {
    setProperties(next);
    onChange(serializeProperties(next), next);
  };

  const addProperty = () => {
    const newProp: PropertyItem = {
      id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Prop${properties.length + 1}`,
      type: "string",
      isRequired: true,
      maxLength: 200,
      format: "none",
      uiWidget: "auto",
      isSearchable: false,
      isFilterable: false,
      isSortable: true,
      showInList: true,
      showInForm: true,
      showInDetail: true,
    };
    emitChange([...properties, newProp]);
  };

  const removeProperty = (id: string) => {
    emitChange(properties.filter((p) => p.id !== id));
  };

  const updateProperty = (id: string, updates: Partial<PropertyItem>) => {
    emitChange(
      properties.map((p) => {
        if (p.id !== id) return p;
        const updated = { ...p, ...updates };
        if (updates.type && updates.type !== p.type) {
          if (updates.type === "string") {
            updated.maxLength = 200;
            updated.uiWidget = "Input";
          } else if (updates.type === "decimal") {
            updated.precision = 18;
            updated.scale = 2;
            updated.minValue = 0;
            updated.format = "money";
            updated.uiWidget = "CurrencyInput";
          } else if (updates.type === "enum") {
            updated.enumValues = updated.enumValues?.length
              ? updated.enumValues
              : ["Pending", "Active", "Archived"];
            updated.defaultValue = updated.enumValues[0];
            updated.isFilterable = true;
            updated.uiWidget = "Select";
          } else if (updates.type === "FK") {
            const firstIntra = blueprintEntities?.find((e) => e.name !== currentEntityName)?.name;
            updated.fkEntity = updated.fkEntity || firstIntra || "Customer";
            updated.relationshipType = firstIntra ? "intra-module-fk" : "intra-module-fk";
            updated.cardinality = "ManyToOne";
            updated.onDelete = "Restrict";
            updated.fkDisplayField = "Name";
            updated.navigationName = updated.fkEntity;
            updated.isIndexed = true;
            updated.isFilterable = true;
            updated.uiWidget = "Combobox";
            if (/^Prop\d+$/i.test(updated.name)) {
              updated.name = `${updated.fkEntity}Id`;
            }
          } else if (updates.type === "bool") {
            updated.isRequired = false;
            updated.defaultValue = "false";
            updated.uiWidget = "Switch";
          } else if (updates.type === "datetime") {
            updated.uiWidget = "DatePicker";
          }
        }
        return updated;
      })
    );
  };

  const applySmartPreset = (preset: "title" | "amount" | "status" | "email" | "fk" | "isActive" | "sequence" | "computed") => {
    const id = `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let newProp: PropertyItem;

    switch (preset) {
      case "title":
        newProp = {
          id,
          name: "Title",
          type: "string",
          isRequired: true,
          maxLength: 200,
          format: "none",
          uiWidget: "Input",
          isSearchable: true,
          isSortable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
        };
        break;
      case "email":
        newProp = {
          id,
          name: "Email",
          type: "string",
          isRequired: true,
          maxLength: 256,
          format: "email",
          uiWidget: "Input",
          isUnique: true,
          isIndexed: true,
          isSearchable: true,
          isSortable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
        };
        break;
      case "amount":
        newProp = {
          id,
          name: "TotalAmount",
          type: "decimal",
          isRequired: true,
          minValue: 0,
          precision: 18,
          scale: 2,
          format: "money",
          uiWidget: "CurrencyInput",
          isSortable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
        };
        break;
      case "status":
        newProp = {
          id,
          name: "Status",
          type: "enum",
          isRequired: true,
          enumValues: ["Draft", "Submitted", "Approved", "Rejected"],
          defaultValue: "Draft",
          uiWidget: "Badge",
          isFilterable: true,
          isIndexed: true,
          isSortable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
        };
        break;
      case "fk": {
        const target = blueprintEntities?.find((e) => e.name !== currentEntityName)?.name || "Customer";
        newProp = {
          id,
          name: `${target}Id`,
          type: "FK",
          isRequired: true,
          fkEntity: target,
          relationshipType: "intra-module-fk",
          cardinality: "ManyToOne",
          onDelete: "Restrict",
          fkDisplayField: "Name",
          navigationName: target,
          uiWidget: "Combobox",
          isIndexed: true,
          isFilterable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
        };
        break;
      }
      case "sequence":
        newProp = {
          id,
          name: "ReferenceNumber",
          type: "string",
          isRequired: true,
          maxLength: 40,
          isUnique: true,
          isIndexed: true,
          isSearchable: true,
          isReadOnly: true,
          autoSequencePattern: `${(currentEntityName || "INV").slice(0, 3).toUpperCase()}-{YYYY}-{SEQ:6}`,
          uiWidget: "Input",
          showInList: true,
          showInForm: false,
          showInDetail: true,
          isExpanded: true,
        };
        break;
      case "computed":
        newProp = {
          id,
          name: "LineTotal",
          type: "decimal",
          isRequired: true,
          precision: 18,
          scale: 2,
          format: "money",
          isComputed: true,
          computedExpression: "Amount * 1.15m",
          isReadOnly: true,
          uiWidget: "CurrencyInput",
          showInList: true,
          showInForm: false,
          showInDetail: true,
          isExpanded: true,
        };
        break;
      case "isActive":
        newProp = {
          id,
          name: "IsActive",
          type: "bool",
          isRequired: false,
          defaultValue: "true",
          uiWidget: "Switch",
          isFilterable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
        };
        break;
    }

    const exists = properties.some(
      (p) => p.name.toLowerCase() === newProp.name.toLowerCase()
    );
    if (exists) {
      newProp.name = `${newProp.name}${properties.length + 1}`;
    }

    emitChange([...properties, newProp]);
  };

  return (
    <div className="space-y-4">
      {/* ── Top Bar: Inherited Base Fields (Entity Mode only) & Smart Presets ─── */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {contextMode === "entity" ? (
          <button
            type="button"
            onClick={() => setShowInherited(!showInherited)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] transition-colors cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Inherited Base Properties (9 fields)</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-mono">
              AggregateRoot&lt;Guid&gt;
            </span>
          </button>
        ) : (
          <span className="text-[11px] font-medium text-[rgb(var(--text-muted))] flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-violet-400" /> Typed Payload &amp; Schema Fields ({properties.length})
          </span>
        )}

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] text-[rgb(var(--text-muted))] flex items-center gap-1 mr-1">
            <Sparkles className="w-3 h-3 text-violet-400" /> Quick Add:
          </span>
          {(
            [
              { id: "title", label: "+ Title" },
              { id: "email", label: "+ Email (VO)" },
              { id: "amount", label: "+ Money" },
              { id: "status", label: "+ Status Enum" },
              { id: "fk", label: "+ Relation (FK)" },
              { id: "sequence", label: "+ Auto-Seq #" },
              { id: "computed", label: "+ Formula" },
              { id: "isActive", label: "+ IsActive" },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applySmartPreset(preset.id)}
              className="px-2 py-1 rounded-md bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/20 text-[11px] font-medium text-violet-300 transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Collapsible Inherited Base Properties Panel ───────────── */}
      {contextMode === "entity" && showInherited && (
        <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {BASE_INHERITED_FIELDS.map((field) => (
            <div
              key={field.name}
              className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-base))]/70 border border-[rgb(var(--border-subtle))]"
            >
              <div>
                <span className="text-xs font-mono font-semibold text-emerald-300">
                  {field.name}
                </span>
                <p className="text-[10px] text-[rgb(var(--text-muted))]">{field.desc}</p>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/30 text-[rgb(var(--text-secondary))]">
                {field.type}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ── Properties List ───────────────────────────────────────── */}
      <div className="space-y-2.5">
        {properties.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-[rgb(var(--border-subtle))] text-center">
            <p className="text-xs text-[rgb(var(--text-muted))]">
              No custom properties defined yet. Click &quot;Add Property&quot; or use a Quick Add preset above.
            </p>
          </div>
        ) : (
          properties.map((prop, index) => {
            const typeMeta = PROPERTY_TYPES.find((t) => t.value === prop.type) || PROPERTY_TYPES[0];
            const isNameValid = /^[A-Z][a-zA-Z0-9]*$/.test(prop.name.trim());
            const availableFormats = SMART_FORMATS.filter((f) => f.appliesTo.includes(prop.type));
            const targetInBlueprint =
              prop.type === "FK" &&
              prop.fkEntity &&
              prop.relationshipType !== "cross-module-guid" &&
              blueprintEntities?.find((e) => e.name === prop.fkEntity && e.name !== currentEntityName);

            return (
              <div
                key={prop.id}
                className="p-3 rounded-xl bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] hover:border-violet-500/30 transition-all space-y-2.5"
              >
                {/* Row 1: Primary Field Controls (Responsive Flex Wrap so it never overflows narrow columns) */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 text-[rgb(var(--text-muted))] cursor-grab shrink-0">
                    <GripVertical className="w-3.5 h-3.5 opacity-40" />
                    <span className="text-[10px] font-mono w-4 text-center">
                      #{index + 1}
                    </span>
                  </div>

                  {/* Property Name (PascalCase) */}
                  <div className="relative flex-1 min-w-[130px]">
                    <input
                      type="text"
                      value={prop.name}
                      onChange={(e) =>
                        updateProperty(prop.id, { name: e.target.value })
                      }
                      placeholder="PropertyName (PascalCase)"
                      className={cn(
                        "w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border text-xs font-mono text-[rgb(var(--text-primary))] outline-none transition-colors",
                        isNameValid
                          ? "border-[rgb(var(--border-subtle))] focus:border-violet-500"
                          : "border-amber-500/50 focus:border-amber-500"
                      )}
                    />
                    {!isNameValid && prop.name.trim().length > 0 && (
                      <span
                        title="Should be PascalCase (start with uppercase letter)"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-amber-400"
                      >
                        <AlertCircle className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>

                  {/* Property Data Type Select */}
                  <select
                    value={prop.type}
                    onChange={(e) =>
                      updateProperty(prop.id, {
                        type: e.target.value as PropertyType,
                      })
                    }
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg border text-xs font-medium outline-none cursor-pointer transition-colors shrink-0",
                      typeMeta.color
                    )}
                  >
                    {PROPERTY_TYPES.map((t) => (
                      <option
                        key={t.value}
                        value={t.value}
                        className="bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-primary))]"
                      >
                        {t.icon} {t.label}
                      </option>
                    ))}
                  </select>

                  {/* Required Toggle */}
                  {prop.type !== "bool" && (
                    <button
                      type="button"
                      onClick={() =>
                        updateProperty(prop.id, { isRequired: !prop.isRequired })
                      }
                      className={cn(
                        "px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-all cursor-pointer flex items-center gap-1 shrink-0",
                        prop.isRequired
                          ? "bg-violet-500/20 text-violet-300 border-violet-500/30"
                          : "bg-transparent text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))]"
                      )}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {prop.isRequired ? "Req" : "Opt"}
                    </button>
                  )}

                  {/* Quick Badge Indicators */}
                  <div className="hidden md:flex items-center gap-1">
                    {prop.isUnique && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[9px] font-mono">
                        UQ
                      </span>
                    )}
                    {prop.isIndexed && !prop.isUnique && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[9px] font-mono">
                        IX
                      </span>
                    )}
                    {prop.isEncryptedPii && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[9px] font-mono">
                        PII
                      </span>
                    )}
                    {prop.autoSequencePattern && (
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[9px] font-mono">
                        SEQ
                      </span>
                    )}
                    {prop.isComputed && (
                      <span className="px-1.5 py-0.5 rounded bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30 text-[9px] font-mono">
                        CALC
                      </span>
                    )}
                  </div>

                  {/* Deep Options Drawer Toggle */}
                  <button
                    type="button"
                    onClick={() =>
                      updateProperty(prop.id, { isExpanded: !prop.isExpanded })
                    }
                    className={cn(
                      "px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-all cursor-pointer flex items-center gap-1 shrink-0",
                      prop.isExpanded
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/30"
                        : "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-secondary))] border-[rgb(var(--border-subtle))] hover:text-[rgb(var(--text-primary))]"
                    )}
                    title="Configure Indexing, PII Encryption, Computed/Auto-Sequence, Search/Filter/Sort & UI Widget"
                  >
                    <Sliders className="w-3 h-3" />
                    <span className="hidden sm:inline">Options</span>
                    {prop.isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  {/* Delete Button */}
                  <button
                    type="button"
                    onClick={() => removeProperty(prop.id)}
                    className="p-1.5 rounded-lg text-[rgb(var(--text-muted))] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer ml-auto shrink-0"
                    title="Remove property"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Row 2: Contextual Inline Constraints (String / Number / Enum / Searchable FK Combobox) */}
                <div className="pl-6 flex flex-wrap items-center gap-3 text-xs">
                  {prop.type === "string" && (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[rgb(var(--text-muted))]">Min:</span>
                        <input
                          type="number"
                          value={prop.minLength ?? ""}
                          placeholder="0"
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              minLength: e.target.value === "" ? undefined : parseInt(e.target.value) || 0,
                            })
                          }
                          className="w-16 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[rgb(var(--text-muted))]">Max:</span>
                        <input
                          type="number"
                          value={prop.maxLength ?? 200}
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              maxLength: parseInt(e.target.value) || 200,
                            })
                          }
                          className="w-16 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[rgb(var(--text-muted))]">Format:</span>
                        <select
                          value={prop.format || "none"}
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              format: e.target.value as SmartFormat,
                            })
                          }
                          className="px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))]"
                        >
                          {availableFormats.map((f) => (
                            <option key={f.value} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {(prop.type === "int" || prop.type === "decimal") && (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[rgb(var(--text-muted))]">Min:</span>
                        <input
                          type="number"
                          value={prop.minValue ?? ""}
                          placeholder="None"
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              minValue: e.target.value === "" ? undefined : parseFloat(e.target.value),
                            })
                          }
                          className="w-20 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[rgb(var(--text-muted))]">Max:</span>
                        <input
                          type="number"
                          value={prop.maxValue ?? ""}
                          placeholder="None"
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              maxValue: e.target.value === "" ? undefined : parseFloat(e.target.value),
                            })
                          }
                          className="w-20 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                        />
                      </div>
                    </>
                  )}

                  {prop.type === "decimal" && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[rgb(var(--text-muted))]">Precision(P,S):</span>
                      <input
                        type="number"
                        value={prop.precision ?? 18}
                        onChange={(e) =>
                          updateProperty(prop.id, { precision: parseInt(e.target.value) || 18 })
                        }
                        className="w-14 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                      />
                      <input
                        type="number"
                        value={prop.scale ?? 2}
                        onChange={(e) =>
                          updateProperty(prop.id, { scale: parseInt(e.target.value) || 0 })
                        }
                        className="w-12 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                      />
                    </div>
                  )}

                  {prop.type === "enum" && (
                    <EnumChoicesManager
                      prop={prop}
                      onUpdate={(updates) => updateProperty(prop.id, updates)}
                    />
                  )}

                  {/* ── Studio 3.0 Searchable FK & Relation Builder ─────────────── */}
                  {prop.type === "FK" && (
                    <div className="w-full space-y-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <EntityRelationCombobox
                          prop={prop}
                          currentEntityName={currentEntityName}
                          blueprintEntities={blueprintEntities}
                          workspaceModules={workspaceModules}
                          availableModules={availableModules}
                          onSelectTarget={(sel) => {
                            updateProperty(prop.id, {
                              fkEntity: sel.fkEntity,
                              fkModule: sel.fkModule,
                              relationshipType: sel.relationshipType,
                              fkDisplayField: sel.fkDisplayField ?? prop.fkDisplayField ?? "Name",
                              navigationName: sel.navigationName ?? sel.fkEntity,
                              ...(sel.suggestedPropName ? { name: sel.suggestedPropName } : {}),
                            });
                          }}
                        />

                        {/* Relationship Architecture Mode */}
                        <select
                          value={prop.relationshipType || "intra-module-fk"}
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              relationshipType: e.target.value as RelationshipType,
                            })
                          }
                          className="px-2 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-rose-500/30 text-xs text-[rgb(var(--text-primary))]"
                        >
                          <option value="intra-module-fk">Intra-Module Physical FK (.HasOne)</option>
                          <option value="cross-module-guid">Cross-Module Logical ID (Guid Only)</option>
                          <option value="one-to-many-collection">1:N Domain Collection (IReadOnlyCollection)</option>
                        </select>

                        {/* Cardinality */}
                        <select
                          value={prop.cardinality || "ManyToOne"}
                          onChange={(e) => {
                            const card = e.target.value as RelationCardinality;
                            updateProperty(prop.id, {
                              cardinality: card,
                              isUnique: card === "OneToOne" ? true : prop.isUnique,
                              relationshipType:
                                card === "OneToMany" ? "one-to-many-collection" : prop.relationshipType,
                            });
                          }}
                          className="px-2 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
                          title="Relationship Cardinality"
                        >
                          <option value="ManyToOne">N:1 (Many-to-One)</option>
                          <option value="OneToOne">1:1 (Unique FK)</option>
                          <option value="OneToMany">1:N (Collection)</option>
                          <option value="ManyToMany">N:M (Join Table)</option>
                        </select>

                        {/* OnDelete Policy (for physical FKs) */}
                        {prop.relationshipType !== "cross-module-guid" && (
                          <select
                            value={prop.onDelete || "Restrict"}
                            onChange={(e) =>
                              updateProperty(prop.id, {
                                onDelete: e.target.value as OnDeleteBehavior,
                              })
                            }
                            className="px-2 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))]"
                            title="EF Core OnDelete Cascade Behavior"
                          >
                            <option value="Restrict">OnDelete: Restrict</option>
                            <option value="Cascade">OnDelete: Cascade</option>
                            <option value="SetNull">OnDelete: SetNull</option>
                            <option value="NoAction">OnDelete: NoAction</option>
                          </select>
                        )}
                      </div>

                      {/* Sub-row: Display Field for UI Combobox + Bidirectional Inverse Sync */}
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[rgb(var(--text-muted))]">UI Label Field:</span>
                          <input
                            type="text"
                            value={prop.fkDisplayField ?? "Name"}
                            onChange={(e) =>
                              updateProperty(prop.id, { fkDisplayField: e.target.value })
                            }
                            placeholder="Name, Title, Email..."
                            className="w-28 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-[11px] font-mono text-[rgb(var(--text-primary))]"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[rgb(var(--text-muted))]">Nav Prop:</span>
                          <input
                            type="text"
                            value={prop.navigationName ?? prop.fkEntity ?? ""}
                            onChange={(e) =>
                              updateProperty(prop.id, { navigationName: e.target.value })
                            }
                            placeholder={prop.fkEntity || "Navigation"}
                            className="w-28 px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-[11px] font-mono text-[rgb(var(--text-primary))]"
                          />
                        </div>

                        {targetInBlueprint && onAddInverseCollection && currentEntityName && (
                          <button
                            type="button"
                            onClick={() =>
                              onAddInverseCollection(
                                targetInBlueprint.name,
                                `${currentEntityName}s`,
                                currentEntityName
                              )
                            }
                            className="ml-auto flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-medium cursor-pointer transition-colors"
                            title={`Add IReadOnlyCollection<${currentEntityName}> ${currentEntityName}s to ${targetInBlueprint.name}`}
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                            + Sync Inverse Collection on {targetInBlueprint.name}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Row 3: Studio 3.0 Deep Property Configuration Drawer */}
                {prop.isExpanded && (
                  <div className="mt-2 pt-3 border-t border-[rgb(var(--border-subtle))] pl-6 space-y-3 bg-black/20 p-3.5 rounded-xl">
                    {/* Top Row: 3-column Grid for Database & Security, Query & Validation, UI Widget */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {/* Col 1: Database & Persistence */}
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400 flex items-center gap-1">
                          <Database className="w-3 h-3" /> Database &amp; Security
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isUnique: !prop.isUnique, isIndexed: !prop.isUnique ? true : prop.isIndexed })}
                            className={cn(
                              "px-2 py-1 rounded text-[10px] font-medium border cursor-pointer",
                              prop.isUnique
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            Unique Index
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isIndexed: !prop.isIndexed })}
                            className={cn(
                              "px-2 py-1 rounded text-[10px] font-medium border cursor-pointer",
                              prop.isIndexed
                                ? "bg-blue-500/20 text-blue-300 border-blue-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            DB Index (IX)
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isEncryptedPii: !prop.isEncryptedPii })}
                            className={cn(
                              "px-2 py-1 rounded text-[10px] font-medium border cursor-pointer flex items-center gap-1",
                              prop.isEncryptedPii
                                ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            <Lock className="w-2.5 h-2.5" /> AES PII Mask
                          </button>
                        </div>
                        <div className="pt-1">
                          <input
                            type="text"
                            value={prop.defaultValue ?? ""}
                            placeholder="Default value (e.g. 0, Draft)"
                            onChange={(e) => updateProperty(prop.id, { defaultValue: e.target.value })}
                            className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-[11px] font-mono text-[rgb(var(--text-primary))]"
                          />
                        </div>
                      </div>

                      {/* Col 2: Query Specification & Validation */}
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-400 flex items-center gap-1">
                          <Search className="w-3 h-3" /> Query &amp; Validation
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isSearchable: !prop.isSearchable })}
                            className={cn(
                              "px-2 py-1 rounded text-[10px] font-medium border cursor-pointer",
                              prop.isSearchable
                                ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            Global Search
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isFilterable: !prop.isFilterable })}
                            className={cn(
                              "px-2 py-1 rounded text-[10px] font-medium border cursor-pointer",
                              prop.isFilterable
                                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            Filter Chip
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isSortable: !(prop.isSortable ?? true) })}
                            className={cn(
                              "px-2 py-1 rounded text-[10px] font-medium border cursor-pointer",
                              prop.isSortable ?? true
                                ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            Sortable Column
                          </button>
                        </div>
                        {prop.type === "string" && (
                          <input
                            type="text"
                            value={prop.regexPattern ?? prop.pattern ?? ""}
                            placeholder="Regex (e.g. ^[A-Z]{3}-\d+$)"
                            onChange={(e) => updateProperty(prop.id, { regexPattern: e.target.value, pattern: e.target.value })}
                            className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-[11px] font-mono text-[rgb(var(--text-primary))]"
                          />
                        )}
                      </div>

                      {/* Col 3: Frontend UI Widget & Visibility */}
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1">
                          <Eye className="w-3 h-3" /> UI Widget &amp; Surface
                        </div>
                        <select
                          value={prop.uiWidget || "auto"}
                          onChange={(e) => updateProperty(prop.id, { uiWidget: e.target.value as UiWidgetType })}
                          className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-[11px] text-[rgb(var(--text-primary))]"
                        >
                          {UI_WIDGETS.map((w) => (
                            <option key={w.value} value={w.value}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { showInList: !(prop.showInList ?? true) })}
                            className={cn(
                              "px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer",
                              prop.showInList ?? true
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            Table
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { showInForm: !(prop.showInForm ?? true) })}
                            className={cn(
                              "px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer",
                              prop.showInForm ?? true
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            Form
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { isReadOnly: !prop.isReadOnly })}
                            className={cn(
                              "px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer",
                              prop.isReadOnly
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                          >
                            ReadOnly
                          </button>
                          <button
                            type="button"
                            onClick={() => updateProperty(prop.id, { formColSpan: prop.formColSpan === 2 ? 1 : 2 })}
                            className={cn(
                              "px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer",
                              prop.formColSpan === 2
                                ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                            )}
                            title="Toggle 1-column vs 2-column full-row width in Create/Edit Form"
                          >
                            {prop.formColSpan === 2 ? "Span: Full" : "Span: 1/2"}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: Full-Width Formula & Sequence Superpowers */}
                    <div className="pt-2.5 border-t border-[rgb(var(--border-subtle))]/70">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-fuchsia-400 flex items-center justify-between mb-2">
                        <span className="flex items-center gap-1.5">
                          <Calculator className="w-3.5 h-3.5 text-fuchsia-400" />
                          Formula &amp; Sequence Superpowers
                        </span>
                        <span className="text-[10px] text-[rgb(var(--text-muted))] font-normal">
                          Auto-generated formatted sequence codes &amp; computed C# expressions
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 bg-black/25 p-3 rounded-lg border border-fuchsia-500/20">
                        {/* Auto-Sequence */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1 font-medium text-cyan-300" title="Auto-Sequence generates formatted unique identifiers upon creation (e.g. INV-2026-000001)">
                              <Hash className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              Auto-Sequence Pattern:
                            </span>
                            <span className="text-[10px] font-mono text-[rgb(var(--text-muted))]">e.g. INV-{'{YYYY}'}-{'{SEQ:6}'}</span>
                          </div>
                          <input
                            type="text"
                            value={prop.autoSequencePattern ?? ""}
                            placeholder="e.g. INV-{YYYY}-{SEQ:6}"
                            onChange={(e) =>
                              updateProperty(prop.id, {
                                autoSequencePattern: e.target.value || undefined,
                                isReadOnly: Boolean(e.target.value) || prop.isReadOnly,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-cyan-500/30 text-xs font-mono text-[rgb(var(--text-primary))]"
                          />
                          {/* Token Chips */}
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[10px] text-[rgb(var(--text-muted))] mr-0.5">Tokens:</span>
                            {[
                              { token: "{YYYY}", label: "YYYY", tip: "4-digit year (e.g. 2026)" },
                              { token: "{YY}", label: "YY", tip: "2-digit year (e.g. 26)" },
                              { token: "{MM}", label: "MM", tip: "2-digit month (01-12)" },
                              { token: "{DD}", label: "DD", tip: "2-digit day (01-31)" },
                              { token: "{SEQ:6}", label: "SEQ:6", tip: "6-digit padded sequential counter" },
                              { token: "{RAND:4}", label: "RAND:4", tip: "4-character random alphanumeric code" },
                            ].map(({ token, label, tip }) => (
                              <button
                                key={token}
                                type="button"
                                title={tip}
                                onClick={() => {
                                  const current = prop.autoSequencePattern ?? "";
                                  const prefix = current || `${(prop.name || "CODE").toUpperCase().slice(0, 3)}`;
                                  updateProperty(prop.id, {
                                    autoSequencePattern: current ? `${current}-${token}` : `${prefix}-${token}`,
                                    isReadOnly: true,
                                  });
                                }}
                                className="px-2 py-0.5 rounded text-[10px] font-mono bg-cyan-500/10 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 transition-colors cursor-pointer"
                              >
                                +{label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* C# Formula */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1 font-medium text-fuchsia-300" title="C# Computed Expression creates a read-only getter or expression-bodied property calculated on the fly">
                              <Calculator className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
                              C# Computed Formula:
                            </span>
                            <span className="text-[10px] font-mono text-[rgb(var(--text-muted))]">e.g. Price * Quantity</span>
                          </div>
                          <input
                            type="text"
                            value={prop.computedExpression ?? prop.formula ?? ""}
                            placeholder="e.g. Price * Quantity"
                            onChange={(e) =>
                              updateProperty(prop.id, {
                                isComputed: Boolean(e.target.value.trim()),
                                computedExpression: e.target.value || undefined,
                                formula: e.target.value || undefined,
                                isReadOnly: Boolean(e.target.value.trim()) || prop.isReadOnly,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-fuchsia-500/30 text-xs font-mono text-[rgb(var(--text-primary))]"
                          />
                          {/* Formula Presets */}
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[10px] text-[rgb(var(--text-muted))] mr-0.5">Presets:</span>
                            {[
                              "Price * Quantity",
                              "TotalAmount - Discount",
                              "SubTotal * 0.15m",
                              "Count + 1",
                            ].map((f) => (
                              <button
                                key={f}
                                type="button"
                                title={`Insert formula: ${f}`}
                                onClick={() =>
                                  updateProperty(prop.id, {
                                    isComputed: true,
                                    computedExpression: f,
                                    formula: f,
                                    isReadOnly: true,
                                  })
                                }
                                className="px-2 py-0.5 rounded text-[10px] font-mono bg-fuchsia-500/10 hover:bg-fuchsia-500/25 text-fuchsia-300 border border-fuchsia-500/30 transition-colors cursor-pointer"
                              >
                                {f}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ── Add Property Button & Serialized CLI Preview ──────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={addProperty}
          className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-xs font-semibold text-violet-300 transition-all cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Property
        </button>

        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/30 border border-[rgb(var(--border-subtle))] max-w-full overflow-x-auto">
          <span className="text-[10px] uppercase tracking-wider text-[rgb(var(--text-muted))] font-semibold shrink-0">
            CLI String:
          </span>
          <code className="text-[11px] font-mono text-emerald-400 truncate">
            -p &quot;{serializeProperties(properties) || "Empty"}&quot;
          </code>
        </div>
      </div>
    </div>
  );
}
