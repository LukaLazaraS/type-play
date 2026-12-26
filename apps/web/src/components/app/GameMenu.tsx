"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppleLogo, ArrowSquareOut, ChatCircleText, DotsThree, PencilSimple, SignOut, Trash, WindowsLogo } from "@phosphor-icons/react";
import type { Project } from "@typeplay/shared";
import { playUrl } from "@/components/GameFrame";
import { Button } from "@/components/ui/Button";
import { ErrorLine } from "@/components/ui/ErrorLine";
import { InkPill } from "@/components/ui/InkPill";
import { Menu, MenuAsk, MenuItem } from "@/components/ui/Menu";
import { Popover, type PopoverHandle } from "@/components/ui/Popover";
import { people as together } from "@/content/app";
import { appstore } from "@/content/appstore";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { FeedbackDialog, type FeedbackHandle } from "./Feedback";
import { steam } from "@/content/steam";

/** The game's own menu: rename, open in a new tab, send feedback about it, delete (asks first). A
 * member of someone else's game (pair developing) leaves it there instead of deleting it (asks first too). */
export function GameMenu({ project, onRename, onLeft, appStore = false, windows = false }: { project: Project; onRename: () => void; onLeft?: () => void; appStore?: boolean; windows?: boolean }) {
  const router = useRouter();
  const session = useSession();
  const menu = useRef<PopoverHandle>(null);
  const feedback = useRef<FeedbackHandle>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<"delete" | null>(null);
  const member = project.access?.role === "editor";
  const ownerName = project.access?.owner.name ?? "";
  const [error, setError] = useState<string | null>(null);
  const reset = useCallback(() => {
    setAsking(false);
    setError(null);
  }, []);
  const close = () => menu.current?.close();
  const running = project.status === "running";
  const queued = project.status === "queued"; // its build waits for its turn
  // The build going is on a paid plan: ending it charges the credits it used so far, as its Stop does.
  const pays = running && !!project.messages.findLast((m) => m.role === "agent")?.stopPays;

  const remove = async () => {
    setBusy("delete");
    setError(null);
    try {
      if (member) {
        await api.people.leave(project.id);
        close();
        if (onLeft) onLeft();
        else router.replace("/games");
        return;
      }
      await api.remove(project.id);
      router.replace("/games");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  return (
    <>
      <Popover
        id={`game-menu-${project.id}`}
        ref={menu}
        menu
        width={300}
        onClose={reset}
        trigger={(t) => (
          <InkPill {...t} aria-label={`More: rename, download, feedback, ${member ? "leave" : "delete"}`} icon={<DotsThree size={20} weight="bold" aria-hidden="true" />} label="More" />
        )}
      >
        {asking && member ? (
          <MenuAsk
            id={`delete-q-${project.id}`}
            question={together.leaveAsk(ownerName, pays)}
            actions={
              <>
                <Button look="ink" size="small" busy={busy === "delete"} busyLabel={together.leaving} onClick={() => void remove()}>
                  {together.leave}
                </Button>
                <Button look="quiet" size="small" disabled={busy === "delete"} onClick={() => setAsking(false)}>
                  {together.stay}
                </Button>
              </>
            }
          />
        ) : asking ? (
          <MenuAsk
            id={`delete-q-${project.id}`}
            question={
              <>
                <b>Delete {project.name}?</b> Every version goes, and its share page
                {running ? `, and the build that is running now${pays ? " (the credits it used so far are charged)" : ""}` : queued ? ", and the build waiting for its turn" : ""}
                {project.access?.members.length ? ", and everyone you build it with loses it" : ""}. You can&apos;t undo this.
              </>
            }
            actions={
              <>
                <Button look="ink" size="small" busy={busy === "delete"} busyLabel="Deleting…" onClick={() => void remove()}>
                  Delete game
                </Button>
                <Button look="quiet" size="small" disabled={busy === "delete"} onClick={() => setAsking(false)}>
                  Keep it
                </Button>
              </>
            }
          />
        ) : (
          <Menu>
            <MenuItem
              icon={<PencilSimple size={18} weight="bold" aria-hidden="true" />}
              label="Rename"
              onClick={() => {
                close();
                onRename();
              }}
            />
            {project.buildId && (
              <MenuItem
                icon={<ArrowSquareOut size={18} weight="bold" aria-hidden="true" />}
                label="Play in a new tab"
                href={playUrl(project.buildId)}
                newTab
                phoneOnly
                onClick={close}
              />
            )}
            {appStore && (
              <MenuItem icon={<AppleLogo size={18} weight="bold" aria-hidden="true" />} label={appstore.menu} href={`/games/${project.id}/ios`} phoneOnly onClick={close} />
            )}
            {windows && (
              <MenuItem icon={<WindowsLogo size={18} weight="bold" aria-hidden="true" />} label={steam.entry} href={`/games/${project.id}/steam`} phoneOnly onClick={close} />
            )}
            <MenuItem
              icon={<ChatCircleText size={18} weight="bold" aria-hidden="true" />}
              label="Send feedback"
              onClick={() => {
                close();
                // The newest answer: the build a note is most likely about.
                const last = project.messages.findLast((m) => m.role === "agent");
                feedback.current?.open({ id: project.id, name: project.name, messageId: last?.id ?? null }, menu.current?.trigger);
              }}
            />
            {member ? (
              <MenuItem icon={<SignOut size={18} weight="bold" aria-hidden="true" />} label={together.leave} onClick={() => setAsking(true)} />
            ) : (
              <MenuItem icon={<Trash size={18} weight="bold" aria-hidden="true" />} label="Delete game" onClick={() => setAsking(true)} />
            )}
          </Menu>
        )}
        {error && <ErrorLine>{error}</ErrorLine>}
      </Popover>
      <FeedbackDialog ref={feedback} email={session.status === "in" ? (session.me?.email ?? null) : null} />
    </>
  );
}
