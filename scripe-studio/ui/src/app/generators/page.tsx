"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { engineApi, type ModuleInfo } from "@/lib/engine-client";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useRunCommand } from "@/hooks/use-run-command";
import {
  Wand2, Zap, Filter, ShieldCheck, List, GitBranch,
  Component, FileCode, Layout, Loader2, CheckCircle2,
  AlertCircle, ChevronRight
} from "lucide-react";

interface GeneratorConfig {
  id: string;
  title: string;
  description: string;
  icon: React.ElementType;
  color: string;
  fields: FieldConfig[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  action: (values: Record<string, string>) => Promise<any>;
}

interface FieldConfig {
  name: string;
  label: string;
  type: "text" | "select" | "textarea" | "checkbox";
  placeholder?: string;
  required?: boolean;
  options?: string[];
  help?: string;
}

export default function GeneratorsPage() {
  const router = useRouter();
  const { run } = useRunCommand();
  const [selectedGenerator, setSelectedGenerator] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [lastResult, setLastResult] = useState<{ id: string; type: string } | null>(null);

  const { data: modules = [] } = useQuery<ModuleInfo[]>({
    queryKey: ["modules"],
    queryFn: () => engineApi.getModules(),
  });

  const moduleOptions = modules.map((m: ModuleInfo) => m.name);

  const generators: GeneratorConfig[] = [
    {
      id: "feature",
      title: "CRUD Feature",
      description: "Full entity with Domain, Application, Infrastructure layers + frontend",
      icon: Zap,
      color: "from-amber-500 to-orange-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity Name", type: "text", required: true, placeholder: "e.g. Invoice" },
        { name: "properties", label: "Properties", type: "textarea", required: true, placeholder: "Title:string:required:max(200),Amount:decimal:required:min(0),Status:enum(Draft|Sent|Paid)" },
        { name: "withWebhooks", label: "Enable Webhook Events", type: "checkbox", help: "IWebhookEmitter on generated CRUD commands" },
      ],
      action: (v) => engineApi.addFeature(v.module, v.entity, v.properties, { withWebhooks: v.withWebhooks === "true" }),
    },
    {
      id: "event",
      title: "Domain Event",
      description: "Event record + handler with AstraFlow INotification pattern",
      icon: Zap,
      color: "from-violet-500 to-purple-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Event Name", type: "text", required: true, placeholder: "e.g. InvoicePaid" },
        { name: "properties", label: "Properties", type: "text", placeholder: "UserId:Guid,Amount:decimal" },
      ],
      action: (v) => engineApi.generateEvent(v.module, v.name, v.properties),
    },
    {
      id: "spec",
      title: "Specification",
      description: "Ardalis.Specification search filter for entities",
      icon: Filter,
      color: "from-cyan-500 to-teal-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity", type: "text", required: true, placeholder: "e.g. Invoice" },
        { name: "filter", label: "Filter Fields", type: "text", placeholder: "search,status,dateRange" },
      ],
      action: (v) => engineApi.generateSpec(v.module, v.entity, v.filter),
    },
    {
      id: "validator",
      title: "Validator",
      description: "FluentValidation rules for a CQRS command",
      icon: ShieldCheck,
      color: "from-emerald-500 to-green-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "command", label: "Command Name", type: "text", required: true, placeholder: "e.g. CreateInvoice" },
        { name: "properties", label: "Validation Rules", type: "text", placeholder: "Title:required:maxLength(200),Amount:min(0)" },
      ],
      action: (v) => engineApi.generateValidator(v.module, v.command, v.properties),
    },
    {
      id: "enum",
      title: "Domain Enum",
      description: "Typed enumeration for status/type fields",
      icon: List,
      color: "from-pink-500 to-rose-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Enum Name", type: "text", required: true, placeholder: "e.g. InvoiceStatus" },
        { name: "values", label: "Values", type: "text", required: true, placeholder: "Draft,Sent,Paid,Overdue,Cancelled" },
      ],
      action: (v) => engineApi.generateEnum(v.module, v.name, v.values),
    },
    {
      id: "middleware",
      title: "Middleware",
      description: "ASP.NET Core pipeline middleware with auto-wiring",
      icon: GitBranch,
      color: "from-blue-500 to-indigo-500",
      fields: [
        { name: "name", label: "Middleware Name", type: "text", required: true, placeholder: "e.g. RequestLogging" },
        { name: "wire", label: "Auto-wire to pipeline", type: "checkbox" },
      ],
      action: (v) => engineApi.generateMiddleware(v.name, v.wire === "true"),
    },
    {
      id: "hook",
      title: "React Hook",
      description: "TanStack Query hook with repository pattern",
      icon: Component,
      color: "from-sky-500 to-blue-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Hook Name", type: "text", required: true, placeholder: "e.g. useInvoices" },
      ],
      action: (v) => engineApi.generateHook(v.module, v.name),
    },
    {
      id: "component",
      title: "React Component",
      description: "Typed component scaffolding (ui, view, form, card, list, or dialog)",
      icon: FileCode,
      color: "from-orange-500 to-red-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Component Name", type: "text", required: true, placeholder: "e.g. InvoiceCard" },
        { name: "type", label: "Type", type: "select", options: ["ui", "view", "form", "card", "list", "dialog"] },
      ],
      action: (v) => engineApi.generateComponent(v.module, v.name, v.type),
    },
    {
      id: "page",
      title: "Next.js Page",
      description: "Route page with permission guard and layout",
      icon: Layout,
      color: "from-fuchsia-500 to-pink-500",
      fields: [
        { name: "route", label: "Route Path", type: "text", required: true, placeholder: "e.g. /invoices" },
        { name: "permission", label: "Required Permission", type: "text", placeholder: "e.g. invoices.view" },
      ],
      action: (v) => engineApi.generatePage(v.route, v.permission),
    },
    {
      id: "dto",
      title: "DTO",
      description: "Request/Response DTOs for a CQRS entity",
      icon: FileCode,
      color: "from-teal-500 to-emerald-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity Name", type: "text", required: true, placeholder: "e.g. Invoice" },
        { name: "properties", label: "Properties", type: "text", placeholder: "Title:string,Amount:decimal" },
      ],
      action: (v) => engineApi.generateDto(v.module, v.entity, { properties: v.properties }),
    },
    {
      id: "mapper",
      title: "AstraFlow Mapper Convention Profile",
      description: "Entity ↔ DTO mapping profile for AstraFlow Mapper",
      icon: GitBranch,
      color: "from-lime-500 to-green-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity Name", type: "text", required: true, placeholder: "e.g. Invoice" },
      ],
      action: (v) => engineApi.generateMapper(v.module, v.entity),
    },
    {
      id: "repository",
      title: "Repository",
      description: "Repository interface + EF Core implementation",
      icon: GitBranch,
      color: "from-amber-500 to-yellow-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity Name", type: "text", required: true, placeholder: "e.g. Invoice" },
      ],
      action: (v) => engineApi.generateRepository(v.module, v.entity),
    },
    {
      id: "service",
      title: "Application Service",
      description: "Domain service class with DI registration",
      icon: Zap,
      color: "from-indigo-500 to-violet-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Service Name", type: "text", required: true, placeholder: "e.g. InvoiceCalculator" },
      ],
      action: (v) => engineApi.generateService(v.module, v.name),
    },
    {
      id: "seeder",
      title: "Database Seeder",
      description: "Data seeder class for dev/production seeding",
      icon: List,
      color: "from-stone-500 to-zinc-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Seeder Name", type: "text", required: true, placeholder: "e.g. InvoiceSeeder" },
      ],
      action: (v) => engineApi.generateSeeder(v.module, v.name),
    },
    {
      id: "test",
      title: "Unit Test",
      description: "Test class with xUnit/Jest scaffolding",
      icon: ShieldCheck,
      color: "from-red-500 to-rose-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity/Name", type: "text", required: true, placeholder: "e.g. Invoice" },
        { name: "type", label: "Test Type", type: "select", options: ["unit", "integration", "e2e"] },
      ],
      action: (v) => engineApi.generateTest(v.module, v.entity, { type: v.type }),
    },
    {
      id: "controller",
      title: "API Controller",
      description: "ASP.NET Controller with CRUD endpoints + auth",
      icon: Layout,
      color: "from-cyan-500 to-blue-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity Name", type: "text", required: true, placeholder: "e.g. Invoice" },
      ],
      action: (v) => engineApi.generateController(v.module, v.entity),
    },
    {
      id: "job",
      title: "Background Job",
      description: "Hangfire/Quartz recurring job with schedule",
      icon: Zap,
      color: "from-slate-500 to-gray-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "name", label: "Job Name", type: "text", required: true, placeholder: "e.g. InvoiceReminderJob" },
        { name: "schedule", label: "Cron Schedule", type: "text", placeholder: "0 3 * * * (daily 3am)" },
      ],
      action: (v) => engineApi.generateJob(v.module, v.name, { schedule: v.schedule }),
    },
    {
      id: "integration-test",
      title: "Integration Test Suite",
      description: "Full integration test with WebApplicationFactory",
      icon: ShieldCheck,
      color: "from-purple-500 to-fuchsia-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
      ],
      action: (v) => engineApi.generateIntegrationTest(v.module),
    },
    {
      id: "full-scaffold",
      title: "Full Scaffold",
      description: "Complete entity: Domain + DTOs + Repository + Controller + Frontend",
      icon: Wand2,
      color: "from-yellow-500 to-amber-500",
      fields: [
        { name: "module", label: "Module", type: "select", required: true, options: moduleOptions },
        { name: "entity", label: "Entity Name", type: "text", required: true, placeholder: "e.g. Invoice" },
        { name: "properties", label: "Properties", type: "textarea", placeholder: "Title:string:required:max(200),Amount:decimal:required" },
      ],
      action: (v) => engineApi.fullScaffold(v.module, v.entity, { properties: v.properties }),
    },
  ];

  const mutation = useMutation({
    mutationFn: async () => {
      const gen = generators.find((g) => g.id === selectedGenerator);
      if (!gen) throw new Error("No generator selected");
      // Use useRunCommand to auto-navigate to terminal
      const result = await run(() => gen.action(formValues), gen.title, { navigate: true });
      return result;
    },
    onSuccess: (data: { id: string } | null) => {
      if (data) {
        setLastResult({ id: data.id, type: selectedGenerator! });
      }
      setFormValues({});
    },
  });

  const activeGen = generators.find((g) => g.id === selectedGenerator);

  return (
    <div className="page-container page-container--lg">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-gradient-to-br from-violet-500/20 to-purple-500/20 border border-violet-500/20">
          <Wand2 className="w-6 h-6 text-violet-400" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Code Generators</h1>
          <p className="text-sm text-[rgb(var(--text-muted))]">
            Scaffold new features, events, validators, components, and more
          </p>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-6">
        {/* Generator Grid */}
        <div className="col-span-12 lg:col-span-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            {generators.map((gen) => {
              const Icon = gen.icon;
              const isSelected = selectedGenerator === gen.id;
              return (
                <button
                  key={gen.id}
                  onClick={() => {
                    setSelectedGenerator(gen.id);
                    setFormValues({});
                    setLastResult(null);
                  }}
                  className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all duration-200 ${
                    isSelected
                      ? "bg-gradient-to-r from-blue-500/10 to-cyan-500/10 border-blue-500/30 ring-1 ring-blue-500/20"
                      : "bg-[rgb(var(--bg-surface))] border-[rgb(var(--border-subtle))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))]"
                  }`}
                >
                  <div className={`p-2 rounded-lg bg-gradient-to-br ${gen.color} shrink-0`}>
                    <Icon className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{gen.title}</div>
                    <div className="text-xs text-[rgb(var(--text-muted))] truncate">{gen.description}</div>
                  </div>
                  <ChevronRight className={`w-4 h-4 shrink-0 transition-colors ${isSelected ? "text-blue-400" : "text-[rgb(var(--text-muted))]"}`} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Generator Form */}
        <div className="col-span-12 lg:col-span-7">
          {activeGen ? (
            <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-6 space-y-5">
              <div className="flex items-center gap-3">
                <div className={`p-2 rounded-lg bg-gradient-to-br ${activeGen.color}`}>
                  <activeGen.icon className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-[rgb(var(--text-primary))]">{activeGen.title}</h2>
                  <p className="text-xs text-[rgb(var(--text-muted))]">{activeGen.description}</p>
                </div>
              </div>

              <div className="space-y-4">
                {activeGen.fields.map((field) => (
                  <div key={field.name}>
                    <label className="block text-xs font-medium text-[rgb(var(--text-secondary))] mb-1.5">
                      {field.label} {field.required && <span className="text-red-400">*</span>}
                    </label>
                    {field.type === "select" ? (
                      <select
                        value={formValues[field.name] ?? ""}
                        onChange={(e) => setFormValues((p) => ({ ...p, [field.name]: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                      >
                        <option value="">Select...</option>
                        {field.options?.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : field.type === "textarea" ? (
                      <textarea
                        value={formValues[field.name] ?? ""}
                        onChange={(e) => setFormValues((p) => ({ ...p, [field.name]: e.target.value }))}
                        placeholder={field.placeholder}
                        rows={3}
                        className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-blue-500/50 font-mono text-xs"
                      />
                    ) : field.type === "checkbox" ? (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={formValues[field.name] === "true"}
                          onChange={(e) => setFormValues((p) => ({ ...p, [field.name]: String(e.target.checked) }))}
                          className="rounded border-[rgb(var(--border-subtle))]"
                        />
                        <span className="text-sm text-[rgb(var(--text-secondary))]">Enable</span>
                      </label>
                    ) : (
                      <input
                        type="text"
                        value={formValues[field.name] ?? ""}
                        onChange={(e) => setFormValues((p) => ({ ...p, [field.name]: e.target.value }))}
                        placeholder={field.placeholder}
                        className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                      />
                    )}
                    {field.help && <p className="text-xs text-[rgb(var(--text-muted))] mt-1">{field.help}</p>}
                  </div>
                ))}
              </div>

              <button
                onClick={() => mutation.mutate()}
                disabled={mutation.isPending}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 text-white text-sm font-semibold hover:from-blue-600 hover:to-cyan-600 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
              >
                {mutation.isPending ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Generating...</>
                ) : (
                  <><Wand2 className="w-4 h-4" /> Generate</>
                )}
              </button>

              {/* Result */}
              {lastResult && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-sm text-emerald-300">
                    Generation started! Track in{" "}
                    <button onClick={() => router.push("/terminal")} className="underline font-medium">Terminal</button>
                  </span>
                </div>
              )}
              {mutation.isError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/20">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span className="text-sm text-red-300">{mutation.error?.message}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-12 flex flex-col items-center justify-center text-center">
              <Wand2 className="w-12 h-12 text-[rgb(var(--text-muted))] mb-4 opacity-30" />
              <p className="text-sm text-[rgb(var(--text-muted))]">
                Select a generator from the list to get started
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
