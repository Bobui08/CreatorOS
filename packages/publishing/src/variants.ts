import { digest, PlatformVariantSchema, type Platform, type PlatformVariant, type PlanSlot } from '@wr/contracts';

export interface ScriptLike {
  title: string;
  hook: string;
  beats: string[];
  cta: string;
}

/**
 * Distinct platform metadata variants from one master (FR08). Field sets follow the A0 capability matrix; nothing here
 * promises platform behaviour. AI disclosure is always true for AI-assisted content. All values are FIXTURE text in A1.
 */
export function buildVariants(script: ScriptLike, slot: PlanSlot, opts: { locale: string; publishAtUtc: string | null }): Array<{ variant: PlatformVariant; metadataHash: string }> {
  const out: Array<{ variant: PlatformVariant; metadataHash: string }> = [];
  for (const p of slot.platforms as Platform[]) {
    let v: PlatformVariant;
    if (p === 'youtube') {
      v = {
        platform: 'youtube',
        title: script.title.slice(0, 100),
        description: `${script.hook}\n\n${script.beats.join('\n')}\n\n${script.cta}\n\nAI-assisted content. (SIMULATED metadata)`.slice(0, 5000),
        tags: ['ai tools', 'automation', 'productivity'],
        categoryId: '28',
        defaultLanguage: opts.locale.slice(0, 2),
        containsSyntheticMedia: true,
        selfDeclaredMadeForKids: false,
        privacyStatus: 'private',
        publishAtUtc: opts.publishAtUtc,
      };
    } else if (p === 'facebook') {
      v = { platform: 'facebook', caption: `${script.hook} ${script.cta} #ai #automation`.slice(0, 2200), aiDisclosure: true, scheduledPublishTimeUtc: opts.publishAtUtc };
    } else {
      v = {
        platform: 'tiktok',
        caption: `${script.hook} #aitools #productivity`.slice(0, 2200),
        coverTimestampMs: 1000,
        disclosure: { aiGenerated: true, brandedContent: slot.monetization === 'affiliate' },
        consentChecklist: ['Owner reviews the final video in the TikTok app', 'Owner confirms AI-generated content label', 'Owner confirms branded-content toggle if affiliate', 'Owner posts or schedules manually in TikTok'],
        manualScheduleNote: 'MANUAL_REQUIRED: no eligible $0 automated TikTok path (A0). Upload and schedule in the TikTok app.',
      };
    }
    const parsed = PlatformVariantSchema.parse(v);
    out.push({ variant: parsed, metadataHash: digest(parsed) });
  }
  return out;
}

/** Version hash of what a destination will receive: release digest + destination metadata hash. */
export function intentVersionHash(releaseDigest: string, destination: Platform, metadataHash: string): string {
  return digest({ releaseDigest, destination, metadataHash });
}
