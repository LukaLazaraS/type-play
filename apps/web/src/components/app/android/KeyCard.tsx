"use client";

import { useState } from "react";
import type { AndroidKeyInfo } from "@typeplay/shared";
import { ActionButton } from "@/components/ui/ActionButton";
import { Card } from "@/components/ui/Card";
import { TextButton } from "@/components/ui/TextButton";
import { android } from "@/content/android";
import { api, saveFile } from "@/lib/api";
import { dayOf } from "@/lib/format";

/** Download signing key (the .zip with the key file and a README with its password; 5 a day) and the line on what is
 * in it and how often it was downloaded: the key card's, and the Play wizard's key step's. The file is fetched only when
 * the owner presses the button. */
export function KeyDownload({ projectId, info, onDownloaded }: { projectId: string; info: AndroidKeyInfo; onDownloaded: () => void }) {
  const t = android.key;
  return (
    <>
      <ActionButton label={t.download} busyLabel={t.downloading} run={async () => saveFile(await api.android.keyZip(projectId))} onDone={onDownloaded} />
      <p className="field-hint">
        {t.inside} {info.downloadedAt ? t.downloaded(info.downloads, dayOf(info.downloadedAt)) : t.never}
      </p>
    </>
  );
}

/** The game's upload key: what it is in one breath, the download, and what to do if it is lost behind a toggle. */
export function KeyCard({ projectId, info, onDownloaded }: { projectId: string; info: AndroidKeyInfo; onDownloaded: () => void }) {
  const t = android.key;
  const [more, setMore] = useState(false);

  // In pairs with colons, as Play Console and keytool print it, so two copies compare by eye; the
  // line may break only between groups of four pairs.
  const groups = info.certSha256.toUpperCase().match(/.{1,8}/g)?.map((g) => g.match(/.{1,2}/g)!.join(":")) ?? [info.certSha256];
  return (
    <Card title={t.title} titleId="droid-key" className="droid__key">
      <p className="acct__note">{t.text}</p>
      <KeyDownload projectId={projectId} info={info} onDownloaded={onDownloaded} />
      <TextButton look="standalone" aria-expanded={more} aria-controls="droid-key-more" onClick={() => setMore((m) => !m)}>
        {t.lostTitle}
      </TextButton>
      {more && (
        <div id="droid-key-more" className="droid__more">
          <p className="acct__note">{t.lost}</p>
          <p className="acct__note">{t.more}</p>
          <dl className="droid__facts">
            <div>
              <dt>{t.fingerprint}</dt>
              <dd className="figures droid__fingerprint">
                {groups.map((g, i) => (
                  <span key={i}>
                    {g}
                    {i < groups.length - 1 && ":"}
                    <wbr />
                  </span>
                ))}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </Card>
  );
}
