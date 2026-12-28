import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { isLegacyPlaintext } from "@/lib/credentials";
import { listMembers } from "@/lib/identity";
import { Card, PageHeader } from "@/components/ui";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";
import {
  AccessSettings,
  FairUseSettings,
  AirtelSettings,
  MpesaTillSettings,
  RadiusServerSettings,
  SupportSettings,
} from "@/components/settings-forms";
import { readMpesaSettings } from "@/lib/mpesa-settings";
import { readSettings, readFairUseSettings } from "@/lib/settings";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import { SettingsWebhooks } from "@/components/settings-webhooks";

export const dynamic = "force-dynamic";

/**
 * The settings.
 *
 * Everything an operator sets once and then leaves alone:
 *
 *   * the M-Pesa account — the till the customers pay into, and the
 *     credentials that move the money
 *   * the Airtel Money client, for the customers who hold an Airtel wallet
 *   * the support policy — how long a ticket may take and who answers it
 *   * the guest and rogue device profiles, which are written to the routers
 *   * the RADIUS server address the routers authenticate against
 *
 * The routers themselves stay on the network page. A router is a physical
 * machine that is registered, wired and checked; it is not a setting.
 */
export default async function SettingsPage() {
  const session = await requireStaff("/dashboard/settings");

  const loaded = await loadTogether([
    readMpesaSettings(session.tenantId),
    readSettings(session.tenantId, "support"),
    readSettings(session.tenantId, "access"),
    readFairUseSettings(session.tenantId),
    withTenant(session.tenantId, (tx) =>
      tx.tenant.findUnique({ where: { id: session.tenantId } }),
    ),
    listMembers(session.tenantId),
    withTenant(session.tenantId, (tx) => tx.nasDevice.count()),
    withTenant(session.tenantId, (tx) => tx.plan.count()),
  ] as const);

  const header = (
    <PageHeader
      title="Settings"
    />
  );

  if (!loaded.ok) {
    return (
      <>
        {header}
        <PanelProblem label="Settings" />
      </>
    );
  }

  const [mpesa, support, access, fairUse, tenant, staff, nasCount, planCount] =
    loaded.value;

  const supportDoc = support as unknown as Record<string, unknown>;
  const accessDoc = access as unknown as {
    fixedGuest: { profileName: string; downloadKbps: number; uploadKbps: number; sessionTimeoutMinutes: number };
    hotspotGuest: { profileName: string; downloadKbps: number; uploadKbps: number; sessionTimeoutMinutes: number };
    rogue: { profileName: string; downloadKbps: number; uploadKbps: number; sessionTimeoutMinutes: number };
  };

  const rules = Array.isArray(supportDoc.agentRules)
    ? (supportDoc.agentRules as Array<{ keyword: string; agent: string }>)
    : [{ keyword: "all", agent: "" }];

  const sources = Array.isArray(supportDoc.sources)
    ? (supportDoc.sources as string[])
    : [];

  const mpesaConfigured = Boolean(mpesa.consumerKey && mpesa.paybill);

  // Report legacy plaintext values without ever returning the secret itself.
  const secretInTheClear = isLegacyPlaintext(tenant?.mpesaConsumerSecret);
  const passkeyInTheClear = isLegacyPlaintext(tenant?.mpesaPasskey);
  const initiatorPasswordInTheClear = mpesa.initiatorPasswordInTheClear;
  const airtelClientSecretInTheClear = isLegacyPlaintext(tenant?.airtelClientSecret);
  const airtelCallbackSecretInTheClear = isLegacyPlaintext(tenant?.airtelCallbackSecret);

  return (
    <>
      {header}

      <Card
        className="mb-4"
        title="M-Pesa"
        description="The account your customers pay into"
        action={
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] ${
              mpesaConfigured
                ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                : "border-rose-500/20 bg-rose-500/10 text-rose-500"
            }`}
          >
            {mpesaConfigured ? "configured" : "not configured"}
          </span>
        }
      >
        <MpesaTillSettings
          accountType={mpesa.accountType}
          paybill={mpesa.paybill}
          headOfficeShortCode={mpesa.headOfficeShortCode}
          storeShortCode={mpesa.storeShortCode}
          storeTillNumber={mpesa.storeTillNumber}
          consumerKey={mpesa.consumerKey}
          hasConsumerSecret={mpesa.hasConsumerSecret}
          hasPasskey={mpesa.hasPasskey}
          initiatorUsername={mpesa.initiatorUsername}
          hasInitiatorPassword={mpesa.hasInitiatorPassword}
          nominatedPhoneNumber={mpesa.nominatedPhoneNumber}
          apiVersion={mpesa.apiVersion}
          autoRegisterCallback={mpesa.autoRegisterCallback}
          consumerSecretInTheClear={secretInTheClear}
          passkeyInTheClear={passkeyInTheClear}
          initiatorPasswordInTheClear={initiatorPasswordInTheClear}
        />
        <p className="mt-3 text-xs text-zinc-500">
          Hotspot and fixed products pay into this one number. The consumer
          secret, the passkey and the initiator password are encrypted at rest
          with APP_ENCRYPTION_KEY and are never returned by any endpoint.
        </p>
      </Card>

      <Card className="mb-4" title="Webhooks" description="Secure event delivery to systems you control">
        <SettingsWebhooks events={WEBHOOK_EVENTS} />
      </Card>

      <Card
        className="mb-4"
        title="Support"
        description="How long a ticket may take, who answers it, and what is said"
      >
        <SupportSettings
          targetResolutionHours={Number(supportDoc.targetResolutionHours ?? 24)}
          firstResponseHours={Number(supportDoc.firstResponseHours ?? 2)}
          preferredAction={String(supportDoc.preferredAction ?? "ticket")}
          forwardToEmail={String(supportDoc.forwardToEmail ?? "")}
          notifyCustomerOnCreate={supportDoc.notifyCustomerOnCreate !== false}
          notifyCustomerSubject={String(supportDoc.notifyCustomerSubject ?? "")}
          notifyCustomerBody={String(supportDoc.notifyCustomerBody ?? "")}
          acknowledgeBySms={supportDoc.acknowledgeBySms !== false}
          acknowledgeSmsBody={String(supportDoc.acknowledgeSmsBody ?? "")}
          notifyAgentOnCreate={supportDoc.notifyAgentOnCreate !== false}
          notifyAgentSubject={String(supportDoc.notifyAgentSubject ?? "")}
          notifyAgentBody={String(supportDoc.notifyAgentBody ?? "")}
          notifyAgentBySms={supportDoc.notifyAgentBySms !== false}
          notifyAgentSmsBody={String(supportDoc.notifyAgentSmsBody ?? "")}
          notifyAgentOnAssignment={supportDoc.notifyAgentOnAssignment !== false}
          notifyAgentOnReassignment={supportDoc.notifyAgentOnReassignment !== false}
          reassignmentNoticeBody={String(supportDoc.reassignmentNoticeBody ?? "")}
          agentRules={rules}
          sources={sources}
        />
      </Card>

      <Card
        className="mb-4"
        title="Fair-use policy"
        description="One enforcement policy for this ISP; package allowances remain defined on each package"
      >
        <FairUseSettings
          configured={fairUse.configured}
          enabled={fairUse.enabled}
          access={fairUse.access}
          action={fairUse.action}
          throttleKbps={fairUse.throttleKbps}
        />
      </Card>

      <Card
        className="mb-4"
        title="Guest and rogue devices"
        description="The profiles for customers who have not paid, and for devices nobody has claimed"
      >
        <AccessSettings
          fixedGuest={accessDoc.fixedGuest}
          hotspotGuest={accessDoc.hotspotGuest}
          rogue={accessDoc.rogue}
        />
      </Card>

      <Card
        className="mb-4"
        title="Airtel Money credentials"
        description="Take money from Airtel wallets as well"
      >
        <AirtelSettings
          clientId={tenant?.airtelClientId ?? null}
          hasClientSecret={Boolean(tenant?.airtelClientSecret)}
          hasCallbackSecret={Boolean(tenant?.airtelCallbackSecret)}
          clientSecretInTheClear={airtelClientSecretInTheClear}
          callbackSecretInTheClear={airtelCallbackSecretInTheClear}
        />
      </Card>

      <Card
        className="mb-4"
        title="RADIUS server"
        description="The server your routers authenticate against"
      >
        <RadiusServerSettings
          radiusServerIp={tenant?.radiusServerIp ?? null}
        />
        <p className="mt-3 text-xs text-zinc-500">
          This address is pushed to every MikroTik the platform wires up. A
          router pointing at the wrong server fails every login with no
          obvious cause. Each router can override it — the shared secret
          belongs to the router, not to the operator.
        </p>
      </Card>

      <Card
        className="mb-4"
        title="Platform readiness"
        description="What is configured and what is still missing"
      >
          <dl className="space-y-2 text-sm">
            <Row label="Routers registered" value={nasCount} />
            <Row label="Plans defined" value={planCount} />
            <Row label="Staff accounts" value={staff.length} />
            <Row label="eTIMS" value={tenant?.etimsMode ?? "not certified"} />
            <Row label="KRA PIN" value={tenant?.kraPin ?? "not set"} />
          </dl>
          <p className="mt-3 text-xs text-zinc-500">
            eTIMS certification is a KRA process with weeks of lead time. Start
            it early — the invoice schema changes are far cheaper now.
          </p>
        </Card>

        <div id="staff" className="scroll-mt-24">
          <Card
            title="Staff"
            description="People with access to this organisation, their roles and invitations"
            action={
              <Link
                href="/dashboard/system-users"
                className="inline-flex items-center rounded-lg border border-platform-line bg-platform-panel px-2.5 py-1.5 text-[12.5px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50 hover:bg-platform-accent/[0.04]"
              >
                Manage staff
              </Link>
            }
          >
            <p className="text-[13px] leading-relaxed text-platform-muted">
              {staff.length} {staff.length === 1 ? "account is" : "accounts are"}{" "}
              recorded for this organisation. Invite colleagues, change their
              roles and remove access on the Staff page. The last administrator
              cannot be demoted or removed.
            </p>
          </Card>
        </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-mono text-zinc-200">{value}</dd>
    </div>
  );
}
