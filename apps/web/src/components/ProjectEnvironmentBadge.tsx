import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function useProjectEnvironmentInfo(
  group: Pick<SidebarProjectSnapshot, "memberProjects">,
  primaryEnvironmentId: EnvironmentId | null,
) {
  const gt = useGT();
  const remoteMembers = group.memberProjects
    .filter((member) => member.environmentId !== primaryEnvironmentId)
    .map((member) => ({
      ...member,
      environmentLabel: member.environmentLabel ?? gt({ context: "machine location" })`Remote`,
    }))
    .sort((a, b) => a.environmentLabel.localeCompare(b.environmentLabel));
  const first = remoteMembers[0];
  if (!first) return null;
  const labels = remoteMembers
    .map((member) => member.environmentLabel)
    .filter((label, index, all) => all.indexOf(label) === index)
    .join(", ");
  const alsoHere = remoteMembers.length < group.memberProjects.length;
  const description = alsoHere ? gt`Also on ${{ labels }}` : gt`On ${{ labels }}`;
  return { description, environmentId: first.environmentId };
}

export function ProjectEnvironmentBadge(props: {
  readonly group: Pick<SidebarProjectSnapshot, "memberProjects">;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly machineByEnvironmentId: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
}) {
  const info = useProjectEnvironmentInfo(props.group, props.primaryEnvironmentId);
  if (!info) return null;
  const { description, environmentId } = info;
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={description}
          className="inline-flex shrink-0 items-center text-info-foreground"
        />
      }
      label={description}
    >
      <EnvironmentMachineIcon
        aria-hidden
        kind={props.machineByEnvironmentId.get(environmentId) ?? "server"}
        className="size-3.5"
      />
    </SharedTooltipTrigger>
  );
}
