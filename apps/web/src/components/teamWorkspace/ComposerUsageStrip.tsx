import { Link } from "@tanstack/react-router";
import type { ProviderDriverKind } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { personUsedPercent, TEAM_USAGE_WINDOWS, type PersonUsageView } from "./teamUsage.logic";
import type { TeamUsageProviderView } from "./teamUsageData";
import { usageInUseKey } from "./teamUsageInUse";
import { InUseBadge, providerColor, providerName, UsageBar } from "./teamUsageParts";

export interface UsageStripAccount {
  readonly id: string;
  /** Who the account belongs to; null when the PC's owner is unknown. */
  readonly person: string | null;
  readonly provider: string;
  readonly driver: ProviderDriverKind;
  readonly color: string;
  /** The account the next prompt in this chat spends. */
  readonly mine: boolean;
  /** Tasks and chats spending the account right now. */
  readonly live: number;
  readonly session: number | null;
  readonly weekly: number | null;
  readonly stale: boolean;
}

export function stripAccountFromPerson(
  person: PersonUsageView,
  fields: Pick<UsageStripAccount, "provider" | "driver" | "color" | "mine" | "live">,
): UsageStripAccount {
  const percent = (kind: (typeof TEAM_USAGE_WINDOWS)[number]) =>
    person.windows[kind].reading?.usedPercent ?? null;
  return {
    ...fields,
    id: person.id,
    person: person.name,
    session: percent("session"),
    weekly: percent("weekly"),
    stale: personUsedPercent(person).stale,
  };
}

function Reading({
  label,
  used,
  driver,
  stale,
  live,
}: {
  readonly label: string;
  readonly used: number;
  readonly driver: ProviderDriverKind;
  readonly stale: boolean;
  readonly live: number;
}) {
  const percent = Math.round(used);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      {label ? <span className="text-muted-foreground">{label}</span> : null}
      <UsageBar used={used} driver={driver} stale={stale} live={live} className="min-w-8 flex-1" />
      <span className="w-[4ch] text-end font-semibold tabular-nums">{percent}%</span>
    </span>
  );
}

function StripAccount({ account }: { readonly account: UsageStripAccount }) {
  const gt = useGT();
  const { person, provider, driver, color, mine, live, session, weekly } = account;
  const name = person === null ? provider : gt`${{ person }} · ${{ provider }}`;
  const narrowUsed = Math.max(session ?? 0, weekly ?? 0);
  const hasData = session !== null || weekly !== null;
  return (
    <Link
      to="/usage"
      search={{ metric: "limits" }}
      aria-label={gt`Open usage limits for ${{ name }}`}
      aria-current={mine ? "true" : undefined}
      data-in-use={live > 0 ? "" : undefined}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1 text-2xs leading-tight outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        mine ? "bg-card" : "border-border/60",
        !mine && live === 0 && "opacity-65",
      )}
      style={mine ? { borderColor: color } : undefined}
    >
      <span className="flex min-w-0 shrink-0 items-center gap-1.5 font-medium">
        <span className="truncate">{name}</span>
        {mine ? (
          <span
            className="shrink-0 rounded-full px-1.5 py-px text-3xs font-semibold text-background"
            style={{ backgroundColor: color }}
          >
            {gt`This chat`}
          </span>
        ) : null}
      </span>
      {hasData ? (
        <>
          <span className="hidden min-w-0 flex-1 items-center gap-3 @min-[30rem]:flex">
            {TEAM_USAGE_WINDOWS.map((kind) => {
              const used = kind === "session" ? session : weekly;
              return used === null ? null : (
                <Reading
                  key={kind}
                  label={kind === "session" ? gt`5-hour` : gt`Weekly`}
                  used={used}
                  driver={driver}
                  stale={account.stale}
                  live={live}
                />
              );
            })}
          </span>
          <span className="flex min-w-0 flex-1 @min-[30rem]:hidden">
            <Reading label="" used={narrowUsed} driver={driver} stale={account.stale} live={live} />
          </span>
        </>
      ) : (
        <span className="flex-1 text-muted-foreground">{gt`No data`}</span>
      )}
      <InUseBadge count={live} color={color} className="hidden @min-[30rem]:inline-flex" />
    </Link>
  );
}

/**
 * The usage accounts behind the next prompt, always shown under the composer: every person's
 * account for the provider this chat uses, the one this chat spends marked and outlined. Bars
 * glow and shimmer on accounts that have work running.
 */
export function ComposerUsageStrip({
  accounts,
}: {
  readonly accounts: readonly UsageStripAccount[];
}) {
  if (accounts.length === 0) return null;
  return (
    <div className="grid min-w-0 gap-1 @min-[52rem]:grid-cols-2">
      {accounts.map((account) => (
        <StripAccount key={account.id} account={account} />
      ))}
    </div>
  );
}

function MasterCell({
  person,
  driver,
  mine,
  live,
}: {
  readonly person: PersonUsageView;
  readonly driver: TeamUsageProviderView["driver"];
  readonly mine: boolean;
  readonly live: number;
}) {
  const gt = useGT();
  const color = providerColor(driver);
  const { session, weekly } = {
    session: person.windows.session.reading?.usedPercent ?? null,
    weekly: person.windows.weekly.reading?.usedPercent ?? null,
  };
  const { stale } = personUsedPercent(person);
  return (
    <div
      data-in-use={live > 0 ? "" : undefined}
      aria-current={mine ? "true" : undefined}
      className={cn(
        "relative flex min-w-0 flex-col justify-center gap-0.5 rounded-md border px-1.5 py-1.5 text-3xs leading-tight",
        mine ? "bg-card" : "border-border/60",
        !mine && live === 0 && "opacity-60",
      )}
      style={mine ? { borderColor: color } : undefined}
    >
      {mine ? (
        <span
          className="absolute -top-1.5 end-1 rounded-full px-1.5 text-3xs leading-snug font-semibold text-background"
          style={{ backgroundColor: color }}
        >
          {gt`This chat`}
        </span>
      ) : null}
      {session === null && weekly === null ? (
        <span className="text-muted-foreground">{gt`No data`}</span>
      ) : (
        <>
          <span className="hidden min-w-0 flex-col gap-0.5 @min-[30rem]:flex">
            {session === null ? null : (
              <Reading
                label={gt`5-hour`}
                used={session}
                driver={driver}
                stale={stale}
                live={live}
              />
            )}
            {weekly === null ? null : (
              <Reading label={gt`Weekly`} used={weekly} driver={driver} stale={stale} live={live} />
            )}
          </span>
          <span className="flex min-w-0 @min-[30rem]:hidden">
            <Reading
              label=""
              used={Math.max(session ?? 0, weekly ?? 0)}
              driver={driver}
              stale={stale}
              live={live}
            />
          </span>
        </>
      )}
    </div>
  );
}

/**
 * For a master chat: every person's account for every provider, one row per person, one column
 * per provider. A cell glows while this master or any of its tasks, on either PC, spends it.
 */
export function MasterUsageGrid({
  providers,
  inUse,
  ownerId,
  ownDriver,
  running,
}: {
  readonly providers: readonly TeamUsageProviderView[];
  readonly inUse: ReadonlyMap<string, number> | undefined;
  readonly ownerId: string;
  readonly ownDriver: TeamUsageProviderView["driver"] | null;
  readonly running: boolean;
}) {
  const people = providers[0]?.people ?? [];
  if (people.length === 0) return null;
  return (
    <div
      className="grid items-stretch gap-x-1.5 gap-y-1.5"
      style={{ gridTemplateColumns: `auto repeat(${providers.length}, minmax(0, 1fr))` }}
    >
      <span aria-hidden />
      {providers.map(({ driver }) => (
        <span
          key={driver}
          className="flex items-center gap-1 text-3xs font-semibold text-muted-foreground"
        >
          <span
            aria-hidden
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: providerColor(driver) }}
          />
          <span className="truncate">{providerName(driver)}</span>
        </span>
      ))}
      {people.map((person) => (
        <MasterRow
          key={person.id}
          person={person}
          providers={providers}
          inUse={inUse}
          mineDriver={person.id === ownerId ? ownDriver : null}
          running={running}
        />
      ))}
    </div>
  );
}

function MasterRow({
  person,
  providers,
  inUse,
  mineDriver,
  running,
}: {
  readonly person: PersonUsageView;
  readonly providers: readonly TeamUsageProviderView[];
  readonly inUse: ReadonlyMap<string, number> | undefined;
  readonly mineDriver: TeamUsageProviderView["driver"] | null;
  readonly running: boolean;
}) {
  return (
    <>
      <span className="max-w-24 self-center truncate text-2xs font-medium">{person.name}</span>
      {providers.map(({ driver, people }) => {
        const cell = people.find((entry) => entry.id === person.id);
        const mine = mineDriver === driver;
        const live = Math.max(
          inUse?.get(usageInUseKey(person.id, driver)) ?? 0,
          mine && running ? 1 : 0,
        );
        return cell ? (
          <MasterCell key={driver} person={cell} driver={driver} mine={mine} live={live} />
        ) : (
          <span key={driver} />
        );
      })}
    </>
  );
}
