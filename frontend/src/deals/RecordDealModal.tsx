import { useState, type FormEvent } from "react";
import type { AgentProfile } from "../api/auth";
import type { DealCreatePayload, DealLookups } from "../api/deals";
import { propertyCategories, propertyStatuses, propertyTypes } from "../api/properties";
import ModalDialog from "../ModalDialog";
import { FieldInput, FieldSelect, formatPropertyPrice } from "../properties/propertyFields";
import { CatalogModalFooter } from "../sellers/catalogShared";

interface RecordDealModalProps {
  lookups: DealLookups;
  caller: AgentProfile;
  submitting: boolean;
  error?: string;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: DealCreatePayload) => void;
}

function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

function formatCents(cents: bigint): string {
  const whole = cents / 100n;
  const frac = (cents % 100n).toString().padStart(2, "0");
  return `${whole}.${frac}`;
}

function computeCommissionPreview(rawPrice: string): {
  agency: string;
  broker: string;
  total: string;
} | null {
  const match = /^\s*(\d+)(?:\.(\d{1,2}))?\s*$/.exec(rawPrice);
  if (!match) return null;
  const [, whole, frac = ""] = match;
  const cents = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  if (cents <= 0n) return null;
  const agencyCents = roundHalfUpDiv(cents * 45n, 1000n);
  const brokerCents = roundHalfUpDiv(cents * 5n, 1000n);
  const totalCents = agencyCents + brokerCents;
  return {
    agency: formatCents(agencyCents),
    broker: formatCents(brokerCents),
    total: formatCents(totalCents),
  };
}

export default function RecordDealModal({
  lookups,
  caller,
  submitting,
  error,
  onDismissError,
  onClose,
  onSubmit,
}: RecordDealModalProps) {
  const canOverrideAgent = caller.role === "branch_manager" || caller.role === "admin";
  const [propertyId, setPropertyId] = useState("");
  const [clientId, setClientId] = useState("");
  const [dealDate, setDealDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [finalPrice, setFinalPrice] = useState("");
  const [closingAgentId, setClosingAgentId] = useState(String(caller.agent_id));

  const activeAgents = lookups.agents.filter((candidate) => candidate.is_active);
  const managerAgents = activeAgents.length > 0 ? activeAgents : [caller];
  const closingAgentOptions = canOverrideAgent
    ? managerAgents.map(({ agent_id, full_name }) => ({ value: agent_id, label: full_name }))
    : [{ value: caller.agent_id, label: `${caller.full_name} (Self)` }];

  const selectedProperty = lookups.sellableProperties.find(
    (item) => String(item.property_id) === propertyId,
  );
  const preview = computeCommissionPreview(finalPrice);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload: DealCreatePayload = {
      property_id: Number(propertyId),
      client_id: Number(clientId),
      deal_date: dealDate,
      final_price: finalPrice.trim(),
    };
    if (canOverrideAgent && closingAgentId) {
      payload.agent_id = Number(closingAgentId);
    }
    onSubmit(payload);
  }

  return (
    <ModalDialog
      open
      title="Record Finalized Deal"
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div
          role="note"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950"
        >
          Finalizing a Deal is irreversible and will atomically mark the Property as Sold.
        </div>

        <fieldset className="space-y-3" disabled={submitting}>
          <div>
            <FieldSelect
              label="Property"
              options={lookups.sellableProperties.map((prop) => ({
                value: prop.property_id,
                label: `#${prop.property_id} · ${propertyTypes[prop.type]} (${propertyCategories[prop.category]}) · ${prop.area}, ${prop.city} — ${propertyStatuses[prop.status]} (${formatPropertyPrice(prop.price)})`,
              }))}
              placeholder={
                lookups.sellableProperties.length > 0
                  ? "Select an available or reserved property"
                  : "No available or reserved properties"
              }
              value={propertyId}
              onChange={(event) => setPropertyId(event.target.value)}
              required
            />
            {selectedProperty && (
              <p className="mt-1 text-xs text-slate-600">
                Listed at {formatPropertyPrice(selectedProperty.price)} · Listing Agent:{" "}
                {selectedProperty.agent_name}
              </p>
            )}
          </div>

          <FieldSelect
            label="Client"
            options={lookups.clients.map((client) => ({
              value: client.client_id,
              label: `${client.name} (${client.phone}) — Agent: ${client.agent_name}`,
            }))}
            placeholder="Select a client"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            required
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <FieldInput
              label="Deal date"
              type="date"
              value={dealDate}
              onChange={(event) => setDealDate(event.target.value)}
              required
            />
            <FieldInput
              label="Final price (EGP)"
              type="number"
              min="0.01"
              max="999999999999.99"
              step="0.01"
              placeholder="e.g. 3500000.00"
              value={finalPrice}
              onChange={(event) => setFinalPrice(event.target.value)}
              required
            />
          </div>

          <div>
            <FieldSelect
              label="Closing agent"
              options={closingAgentOptions}
              value={closingAgentId}
              onChange={(event) => setClosingAgentId(event.target.value)}
              disabled={!canOverrideAgent}
              required
            />
            {!canOverrideAgent && (
              <p className="mt-1 text-xs text-slate-600">
                Closing Agent is locked to your account. Branch Managers or Admins can assign another Closing Agent.
              </p>
            )}
          </div>
        </fieldset>

        <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 text-sm">
          <p className="font-semibold text-teal-950">
            Preview — calculated and stored authoritatively by SQL Server on save
          </p>
          <dl className="mt-2 grid gap-2 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-600">Agency Commission (4.5%)</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {preview ? formatPropertyPrice(preview.agency) : "EGP 0.00"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-600">Broker Commission (0.5%)</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {preview ? formatPropertyPrice(preview.broker) : "EGP 0.00"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-600">Total Commission (5.0%)</dt>
              <dd className="font-semibold text-teal-900 tabular-nums">
                {preview ? formatPropertyPrice(preview.total) : "EGP 0.00"}
              </dd>
            </div>
          </dl>
        </div>

        <CatalogModalFooter
          submitting={submitting}
          submitDisabled={
            lookups.sellableProperties.length === 0 || lookups.clients.length === 0
          }
          saveLabel="Finalize Deal"
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}
