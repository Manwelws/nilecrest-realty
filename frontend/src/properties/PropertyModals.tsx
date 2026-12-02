import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import type { AgentProfile } from "../api/auth";
import {
  fetchProperty,
  finishingLevels,
  propertyCategories,
  propertyStatuses,
  propertyTypes,
  type PropertyCategory,
  type PropertyLookups,
  type PropertyPayload,
  type PropertyRecord,
} from "../api/properties";
import ModalDialog from "../ModalDialog";
import { CatalogModalFooter, useCatalogQuery } from "../sellers/catalogShared";
import { FieldInput, FieldSelect, formatPropertyPrice, labelOptions, statusActions } from "./propertyFields";

interface ModalProps {
  error?: string;
  onDismissError: () => void;
  onClose: () => void;
}

interface FormModalProps extends ModalProps {
  record?: PropertyRecord;
  lookups: PropertyLookups;
  agentOptions: AgentProfile[];
  caller: AgentProfile;
  submitting: boolean;
  onSubmit: (payload: PropertyPayload) => void;
}

function agentOptions(agents: AgentProfile[]) {
  return agents.map(({ agent_id, full_name }) => ({ value: agent_id, label: full_name }));
}

export function PropertyFormModal({
  record,
  lookups,
  agentOptions: agents,
  caller,
  submitting,
  error,
  onDismissError,
  onClose,
  onSubmit,
}: FormModalProps) {
  const [category, setCategory] = useState<PropertyCategory>(record?.category ?? "resale");
  const [projectId, setProjectId] = useState(record?.project_id ? String(record.project_id) : "");
  const [resaleSeller, setResaleSeller] = useState(record?.owner_id ? String(record.owner_id) : "");
  const editing = record !== undefined;
  const primary = category === "primary";
  const project = lookups.projects.find((item) => String(item.project_id) === projectId);
  const sellerOptions = primary
    ? (project ? [{ value: project.owner_id, label: project.owner_name }] : [])
    : lookups.sellers.map(({ owner_id, name }) => ({ value: owner_id, label: name }));

  const allowedStatuses = record
    ? [record.status, ...statusActions[record.status].map(({ value }) => value)]
    : ["available", "reserved", "off_market"] as const;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? "");
    onSubmit({
      type: text("type"),
      category,
      location_id: Number(text("location_id")),
      finishing_level: text("finishing_level"),
      area_sqm: text("area_sqm"),
      price: text("price"),
      project_id: projectId ? Number(projectId) : null,
      owner_id: primary ? project?.owner_id ?? null : Number(resaleSeller),
      delivery_date: text("delivery_date") || null,
      view: text("view").trim() || null,
      status: text("status"),
      agent_id: editing || agents.length <= 1 ? undefined : Number(text("agent_id")),
    });
  }

  return (
    <ModalDialog
      open
      title={editing ? "Edit Property" : "Add Property"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form className="space-y-4" onSubmit={submit}>
        <fieldset className="grid gap-3 sm:grid-cols-2" disabled={submitting}>
          <FieldSelect
            label="Category"
            options={labelOptions(propertyCategories)}
            value={category}
            onChange={(event) => {
              const nextCategory: PropertyCategory = event.target.value === "primary" ? "primary" : "resale";
              setCategory(nextCategory);
              if (nextCategory === "resale") {
                setProjectId("");
              }
            }}
          />
          <FieldSelect label="Type" name="type" options={labelOptions(propertyTypes)} placeholder="Select a type" defaultValue={record?.type ?? ""} required />
          <FieldSelect
            label={primary ? "Project *" : "Project"}
            options={lookups.projects.map(({ project_id, name, owner_name }) => ({ value: project_id, label: `${name} · ${owner_name}` }))}
            placeholder={primary ? "Select a project" : "No project"}
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            required={primary}
          />
          <FieldSelect
            label="Seller"
            options={sellerOptions}
            placeholder={primary ? "Set by the selected Project" : "Select a seller"}
            value={primary ? project?.owner_id ?? "" : resaleSeller}
            onChange={(event) => setResaleSeller(event.target.value)}
            disabled={primary}
            required={!primary}
          />
          <FieldInput
            label={primary ? "Delivery date *" : "Delivery date"}
            name="delivery_date"
            type="date"
            defaultValue={record?.delivery_date ?? ""}
            required={primary}
          />
          <FieldSelect
            label="Location"
            name="location_id"
            options={lookups.locations.map(({ location_id, area, city }) => ({ value: location_id, label: `${area}, ${city}` }))}
            placeholder="Select a location"
            defaultValue={record?.location_id ?? ""}
            required
          />
          <FieldInput label="Price (EGP)" name="price" type="number" min="0.01" max="999999999999.99" step="0.01" defaultValue={record?.price} required />
          <FieldInput label="Area (m²)" name="area_sqm" type="number" min="0.01" max="99999999.99" step="0.01" defaultValue={record?.area_sqm} required />
          <FieldSelect
            label="Finishing level"
            name="finishing_level"
            options={labelOptions(finishingLevels)}
            defaultValue={record?.finishing_level ?? "fully_finished"}
            required
          />
          <FieldSelect
            label="Status"
            name="status"
            options={allowedStatuses.map((value) => ({ value, label: propertyStatuses[value] }))}
            defaultValue={record?.status ?? "available"}
          />
          <FieldInput label="View" name="view" maxLength={100} defaultValue={record?.view ?? ""} />
          {!editing && agents.length > 1 && (
            <FieldSelect label="Agent" name="agent_id" options={agentOptions(agents)} defaultValue={caller.agent_id} required />
          )}
        </fieldset>
        <CatalogModalFooter
          submitting={submitting}
          saveLabel={editing ? "Save changes" : "Create Property"}
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export function ReassignPropertyModal({
  record, agents, submitting, onSubmit, ...modal
}: ModalProps & {
  record: PropertyRecord;
  agents: AgentProfile[];
  submitting: boolean;
  onSubmit: (agentId: number) => void;
}) {
  const [targetAgent, setTargetAgent] = useState("");
  const targets = agents.filter((agent) => agent.agent_id !== record.agent_id);
  return (
    <ModalDialog open title="Reassign Agent" {...modal}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (targetAgent) onSubmit(Number(targetAgent));
        }}
      >
        <p className="text-sm text-slate-700">Currently assigned to <strong>{record.agent_name}</strong>.</p>
        <FieldSelect
          label="Agent"
          options={agentOptions(targets)}
          placeholder={targets.length === 0 ? "No other active Agents available" : "Select an Agent"}
          value={targetAgent}
          onChange={(event) => setTargetAgent(event.target.value)}
          disabled={submitting || targets.length === 0}
          required
        />
        <CatalogModalFooter submitting={submitting} submitDisabled={!targetAgent} saveLabel="Reassign" onClose={modal.onClose} />
      </form>
    </ModalDialog>
  );
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-600">{label}</dt>
      <dd className="break-words font-medium text-slate-950">{children}</dd>
    </div>
  );
}

export function PropertyDetailModal({ token, id, onClose }: { token: string; id: number; onClose: () => void }) {
  const [error, setError] = useState<string>();
  const fetchDetail = useCallback((signal: AbortSignal) => fetchProperty(token, id, signal), [token, id]);
  const { data: record, loading } = useCatalogQuery(fetchDetail, setError);
  return (
    <ModalDialog open title={`Property #${id}`} error={error} onDismissError={() => setError(undefined)} onClose={onClose}>
      {loading && <p role="status" className="text-sm text-slate-600">Loading Property details…</p>}
      {record && (
        <div className="space-y-4">
          {record.status === "sold" && (
            <p className="rounded-md bg-slate-100 p-3 text-sm text-slate-800">
              This Property is locked. Create a new Property listing for a resale.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <DetailField label="Property">{propertyTypes[record.type]} · {propertyCategories[record.category]}</DetailField>
            <DetailField label="Status">{propertyStatuses[record.status]}</DetailField>
            <DetailField label="Location">{record.area}, {record.city}</DetailField>
            <DetailField label="Price">{formatPropertyPrice(record.price)}</DetailField>
            <DetailField label="Area">{record.area_sqm} m²</DetailField>
            <DetailField label="Finishing level">{finishingLevels[record.finishing_level]}</DetailField>
            <DetailField label="Seller">{record.owner_name}</DetailField>
            {record.project_name && <DetailField label="Project">{record.project_name}</DetailField>}
            {record.delivery_date && <DetailField label="Delivery date">{record.delivery_date}</DetailField>}
            {record.view && <DetailField label="View">{record.view}</DetailField>}
            <DetailField label="Agent">{record.agent_name}</DetailField>
            {record.team_name && <DetailField label="Team">{record.team_name}</DetailField>}
          </dl>
          {record.deal && (
            <section className="space-y-2 border-t border-slate-200 pt-4">
              <h3 className="font-semibold text-slate-950">Finalized Deal</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <DetailField label="Deal date">{record.deal.deal_date}</DetailField>
                <DetailField label="Final price">{formatPropertyPrice(record.deal.final_price)}</DetailField>
                <DetailField label="Closing Agent">{record.deal.closing_agent_name}</DetailField>
                <DetailField label="Client">{record.deal.client_name}</DetailField>
              </dl>
            </section>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
