import { useEffect, useId, useState, type FormEvent } from "react";
import type { AgentProfile } from "../api/auth";
import {
  fetchActiveAgents,
  fetchClientDetail,
  type ClientDetail,
  type ClientPayload,
  type ClientRecord,
  type ClientType,
} from "../api/clients";
import ModalDialog from "../ModalDialog";
import { CatalogModalFooter, formatCatalogError } from "../sellers/catalogShared";

function formatEgp(amount: string): string {
  const num = Number(amount);
  if (!Number.isFinite(num)) return `${amount} EGP`;
  return `${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;
}

export function ClientFormModal({
  open,
  editing,
  token,
  agent,
  submitting,
  error,
  onDismissError,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing: ClientRecord | undefined;
  token: string;
  agent: AgentProfile;
  submitting: boolean;
  error: string | undefined;
  onDismissError: () => void;
  onClose: () => void;
  onSubmit: (payload: ClientPayload) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [type, setType] = useState<ClientType>("end_user");
  const [assignedAgentId, setAssignedAgentId] = useState<string>("");
  const [agents, setAgents] = useState<AgentProfile[]>([]);

  const canAssignOnCreate =
    !editing && (agent.role === "team_lead" || agent.role === "branch_manager" || agent.role === "admin");

  const baseId = useId();

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setPhone(editing?.phone ?? "");
    setEmail(editing?.email ?? "");
    setType(editing?.type ?? "end_user");
    setAssignedAgentId(String(agent.agent_id));
  }, [open, editing, agent.agent_id]);

  useEffect(() => {
    if (!open || !canAssignOnCreate) return;
    const controller = new AbortController();
    const teamScope = agent.role === "team_lead" && agent.team_id !== null ? agent.team_id : undefined;
    void fetchActiveAgents(token, teamScope, controller.signal).then(
      (list) => {
        if (!controller.signal.aborted) setAgents(list);
      },
      () => {
        // Non-blocking: falls back to current agent
      },
    );
    return () => controller.abort();
  }, [open, canAssignOnCreate, token, agent.role, agent.team_id]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const payload: ClientPayload = {
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim() || null,
      type,
    };
    if (canAssignOnCreate && assignedAgentId) {
      payload.agent_id = Number(assignedAgentId);
    }
    onSubmit(payload);
  }

  return (
    <ModalDialog
      open={open}
      title={editing ? "Edit Client" : "Add Client"}
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={`${baseId}-name`} className="mb-1.5 block text-sm font-medium text-slate-700">
            Client name
          </label>
          <input
            id={`${baseId}-name`}
            type="text"
            required
            maxLength={150}
            className="form-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor={`${baseId}-phone`} className="mb-1.5 block text-sm font-medium text-slate-700">
            Phone
          </label>
          <input
            id={`${baseId}-phone`}
            type="tel"
            required
            maxLength={30}
            className="form-input"
            placeholder="01012345678 or +201012345678"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <p className="mt-1 text-xs text-slate-500">
            Local Egyptian numbers starting with 01... automatically normalize to +201...
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${baseId}-email`} className="mb-1.5 block text-sm font-medium text-slate-700">
              Email (optional)
            </label>
            <input
              id={`${baseId}-email`}
              type="email"
              maxLength={255}
              className="form-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-type`} className="mb-1.5 block text-sm font-medium text-slate-700">
              Client type
            </label>
            <select
              id={`${baseId}-type`}
              className="form-input"
              value={type}
              onChange={(e) => setType(e.target.value as ClientType)}
            >
              <option value="end_user">End User</option>
              <option value="investor">Investor</option>
              <option value="corporate">Corporate</option>
            </select>
          </div>
        </div>

        {canAssignOnCreate && (
          <div>
            <label htmlFor={`${baseId}-agent`} className="mb-1.5 block text-sm font-medium text-slate-700">
              Assigned Agent
            </label>
            <select
              id={`${baseId}-agent`}
              className="form-input"
              value={assignedAgentId}
              onChange={(e) => setAssignedAgentId(e.target.value)}
            >
              <option value={String(agent.agent_id)}>{agent.full_name} (Self)</option>
              {agents
                .filter((candidate) => candidate.agent_id !== agent.agent_id)
                .map((candidate) => (
                  <option key={candidate.agent_id} value={String(candidate.agent_id)}>
                    {candidate.full_name}
                    {candidate.team_name ? ` — ${candidate.team_name}` : ""}
                  </option>
                ))}
            </select>
          </div>
        )}

        <CatalogModalFooter
          submitting={submitting}
          saveLabel={editing ? "Save changes" : "Save client"}
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export function ReassignClientModal({
  client,
  token,
  caller,
  submitting,
  error,
  onDismissError,
  onClose,
  onConfirm,
}: {
  client: ClientRecord | undefined;
  token: string;
  caller: AgentProfile;
  submitting: boolean;
  error: string | undefined;
  onDismissError: () => void;
  onClose: () => void;
  onConfirm: (agentId: number) => void;
}) {
  const [targetAgentId, setTargetAgentId] = useState("");
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(false);
  const selectId = useId();

  useEffect(() => {
    if (!client) return;
    setTargetAgentId(String(client.agent_id));
    setLoadingAgents(true);
    const controller = new AbortController();
    const teamScope = caller.role === "team_lead" && caller.team_id !== null ? caller.team_id : undefined;
    void fetchActiveAgents(token, teamScope, controller.signal).then(
      (list) => {
        if (!controller.signal.aborted) {
          setAgents(list);
          setLoadingAgents(false);
        }
      },
      () => {
        if (!controller.signal.aborted) setLoadingAgents(false);
      },
    );
    return () => controller.abort();
  }, [client, token, caller.role, caller.team_id]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!targetAgentId) return;
    onConfirm(Number(targetAgentId));
  }

  return (
    <ModalDialog
      open={Boolean(client)}
      title="Reassign Client"
      error={error}
      onDismissError={onDismissError}
      onClose={onClose}
    >
      {client && (
        <p className="mb-3 text-sm text-slate-600">
          Transfer <span className="font-medium text-slate-900">{client.name}</span> (currently assigned to{" "}
          <span className="font-medium text-slate-900">{client.agent_name}</span>) to another active Agent.
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={selectId} className="mb-1.5 block text-sm font-medium text-slate-700">
            Assign to Agent
          </label>
          <select
            id={selectId}
            required
            disabled={loadingAgents}
            className="form-input"
            value={targetAgentId}
            onChange={(e) => setTargetAgentId(e.target.value)}
          >
            {agents.map((candidate) => (
              <option key={candidate.agent_id} value={String(candidate.agent_id)}>
                {candidate.full_name}
                {candidate.team_name ? ` (${candidate.team_name})` : ""}
              </option>
            ))}
          </select>
        </div>

        <CatalogModalFooter
          submitting={submitting || loadingAgents}
          saveLabel="Confirm reassignment"
          onClose={onClose}
        />
      </form>
    </ModalDialog>
  );
}

export function ClientDetailModal({
  clientId,
  token,
  onClose,
}: {
  clientId: number | undefined;
  token: string;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<ClientDetail>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (clientId === undefined) {
      setDetail(undefined);
      setError(undefined);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    void fetchClientDetail(token, clientId, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          setDetail(result);
          setLoading(false);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) {
          setError(formatCatalogError(failure));
          setLoading(false);
        }
      },
    );
    return () => controller.abort();
  }, [clientId, token]);

  return (
    <ModalDialog
      open={clientId !== undefined}
      title={detail ? detail.name : "Client details"}
      error={error}
      onDismissError={() => setError(undefined)}
      onClose={onClose}
    >
      {loading ? (
        <p role="status" className="text-sm text-slate-600">
          Loading client details…
        </p>
      ) : detail ? (
        <div className="space-y-4">
          <dl className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Phone</dt>
              <dd className="mt-0.5 font-mono text-slate-900">{detail.phone}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</dt>
              <dd className="mt-0.5 text-slate-900">{detail.email ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Team</dt>
              <dd className="mt-0.5 text-slate-900">{detail.team_name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Access</dt>
              <dd className="mt-0.5 text-slate-900">{detail.can_edit ? "Editable" : "Read-Only"}</dd>
            </div>
          </dl>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Recent Deals</h3>
            {detail.recent_deals.length === 0 ? (
              <p className="rounded-lg border border-slate-200 p-3 text-sm text-slate-600">
                No deals recorded for this client yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-2">Date</th>
                      <th scope="col" className="px-3 py-2">Property</th>
                      <th scope="col" className="px-3 py-2">Closing Agent</th>
                      <th scope="col" className="px-3 py-2 text-right">Final Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {detail.recent_deals.map((deal) => (
                      <tr key={deal.deal_id}>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">{deal.deal_date}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{deal.property_title}</td>
                        <td className="px-3 py-2 text-slate-700">{deal.agent_name}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-slate-900">
                          {formatEgp(deal.final_price)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button type="button" className="secondary-button" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </ModalDialog>
  );
}
