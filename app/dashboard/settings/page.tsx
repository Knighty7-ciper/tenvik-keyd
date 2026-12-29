import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { isLegacyPlaintext } from "@/lib/credentials";
import { listMembers } from "@/lib/identity";
import { PageHeader, Panel, StatusPill } from "@/components/platform/ui";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";
import {
  AccessSettings,
  AirtelSettings,
  BrandSettings,
  FairUseSettings,
  MpesaTillSettings,
  RadiusServerSettings,
  SupportSettings,
} from "@/components/settings-forms";
import { readMpesaSettings } from "@/lib/mpesa-settings";
import { readSettings, readFairUseSettings } from "@/lib/settings";
import type { BrandingSettings } from "@/lib/branding";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

/**
 * Workspace settings.
 *
 * Four groups of things an operator sets once: how the workspace looks, how
 * customers pay, how support is handled, and the network defaults written to
 * routers. Integration keys and webhooks live on their own page.
 */
export default async function SettingsPage() {
  const session = await requireStaff("/dashboard/settings");

  const loaded = await loadTogether([
    readMpesaSettings(session.tenantId),
    readSettings(session.tenantId, "support"),
    readSettings(session.tenantId, "access"),
    readFairUseSettings(session.tenantId),
    readSettings(session.tenantId, "branding"),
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
      description="Your brand, payment accounts, support policy and network defaults."
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Settings">
          <PanelProblem label="Settings" />
        </Panel>
      </div>
    );
  }

  const [mpesa, support, access, fairUse, branding, tenant, staff, nasCount, planCount] =
    loaded.value;

  const brand = branding as unknown as BrandingSettings;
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
    <div className="space-y-5">
      {header}

      <Panel
        title="Business brand"
        description="The name and logo staff see in the console and browser tab."
      >
        <BrandSettings
          workspaceName={session.tenantName}
          companyName={brand.companyName ?? ""}
          tagline={brand.tagline ?? ""}
          logoUrl={brand.logoUrl ?? ""}
          supportEmail={brand.supportEmail ?? ""}
          supportPhone={brand.supportPhone ?? ""}
        />
      </Panel>

      <Panel
        title="M-Pesa"
        description="The one account your customers pay into."
        actions={
          <StatusPill tone={mpesaConfigured ? "ok" : "warn"}>
            {mpesaConfigured ? "Configured" : "Not configured"}
          </StatusPill>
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
      </Panel>

      <Panel
        title="Airtel Money"
        description="Take payments from customers who use an Airtel wallet."
      >
        <AirtelSettings
          clientId={tenant?.airtelClientId ?? null}
          hasClientSecret={Boolean(tenant?.airtelClientSecret)}
          hasCallbackSecret={Boolean(tenant?.airtelCallbackSecret)}
          clientSecretInTheClear={airtelClientSecretInTheClear}
          callbackSecretInTheClear={airtelCallbackSecretInTheClear}
        />
      </Panel>

      <Panel
        title="Support"
        description="Ticket targets, who answers each topic, and the messages customers receive."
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
      </Panel>

      <Panel
        title="Fair-use policy"
        description="What happens when a subscriber goes over the allowance on their package."
      >
        <FairUseSettings
          configured={fairUse.configured}
          enabled={fairUse.enabled}
          access={fairUse.access}
          action={fairUse.action}
          throttleKbps={fairUse.throttleKbps}
        />
      </Panel>

      <Panel
        title="Guest and rogue devices"
        description="Profiles written to routers for unpaid customers and unclaimed devices."
      >
        <AccessSettings
          fixedGuest={accessDoc.fixedGuest}
          hotspotGuest={accessDoc.hotspotGuest}
          rogue={accessDoc.rogue}
        />
      </Panel>

      <Panel
        title="RADIUS server"
        description="The server your routers send login requests to."
      >
        <RadiusServerSettings radiusServerIp={tenant?.radiusServerIp ?? null} />
      </Panel>

      <Panel
        title="Connected systems"
        description="API keys, webhook endpoints and their delivery history."
        actions={
          <Link
            href="/dashboard/integrations"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Open API &amp; integrations
          </Link>
        }
      >
        <p className="text-[13px] leading-relaxed text-platform-muted">
          API keys and webhook destinations are managed on one page, with the
          last use of each key and every delivery attempt in the same place.
        </p>
      </Panel>

      <div id="staff" className="scroll-mt-24">
        <Panel
          title="Staff"
          description="People with access to this workspace, their roles and invitations."
          actions={
            <Link
              href="/dashboard/system-users"
              className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
            >
              Manage staff
            </Link>
          }
        >
          <p className="text-[13px] leading-relaxed text-platform-muted">
            {staff.length} {staff.length === 1 ? "account is" : "accounts are"}{" "}
            recorded for this workspace. Invite colleagues, change roles and
            remove access on the Staff page. The last active administrator
            cannot be demoted or removed.
          </p>
        </Panel>
      </div>

      <Panel
        title="Workspace summary"
        description="Current counts and registry details."
      >
        <dl className="grid gap-x-8 gap-y-2.5 text-[13px] sm:grid-cols-2">
          <Row label="Routers registered" value={nasCount} />
          <Row label="Packages defined" value={planCount} />
          <Row label="Staff accounts" value={staff.length} />
          <Row label="eTIMS" value={tenant?.etimsMode ?? "not certified"} />
          <Row label="KRA PIN" value={tenant?.kraPin ?? "not set"} />
        </dl>
      </Panel>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-platform-line/70 pb-2 last:border-0">
      <dt className="text-platform-muted">{label}</dt>
      <dd className="font-mono text-platform-ink">{value}</dd>
    </div>
  );
}
