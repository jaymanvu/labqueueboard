// Reads one photo of a filled-in measurement request (MR) tag with Claude (main process only: the API key never
// reaches the page). The page sends a JPEG it has already scaled down; this returns the fields as written.
//   readTag({client, image, mediaType}) -> {ok: true, reading, model, usage} | {ok: false, code, message}
// codes: 'auth' (bad key), 'rate' (rate limited), 'network', 'refused', 'unreadable' (no usable answer), 'api'.
import Anthropic from '@anthropic-ai/sdk';

export const TAG_MODEL = 'claude-opus-5-6';

const text = { anyOf: [{ type: 'string' }, { type: 'null' }] };
export const TAG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['notTag', 'mrNumber', 'jobNumber', 'shots', 'parts', 'requester', 'dateRun', 'dateDroppedOff', 'reason', 'parentMr', 'unsure', 'note'],
  properties: {
    notTag: { type: 'boolean', description: 'true when the photo does not show a measurement request tag' },
    mrNumber: { ...text, description: 'The printed tag number under the QR code, e.g. "MR-000123"' },
    jobNumber: text,
    shots: text,
    parts: text,
    requester: text,
    dateRun: text,
    dateDroppedOff: text,
    reason: { ...text, description: 'All the Reason lines, joined with spaces' },
    parentMr: { ...text, description: 'The six handwritten digits in the Parent MR boxes, or null when the boxes are empty' },
    unsure: {
      type: 'array',
      items: { type: 'string', enum: ['mrNumber', 'jobNumber', 'shots', 'parts', 'requester', 'dateRun', 'dateDroppedOff', 'reason', 'parentMr'] },
      description: 'Fields whose handwriting you could not read with confidence',
    },
    note: { ...text, description: 'Anything a person checking this tag should know (crossed-out values, writing outside the boxes); null when nothing' },
  },
};

export const TAG_SYSTEM = `You read photos of measurement request tags for a metrology lab, so the lab can add each request to its work queue.

The tag is a printed 100 x 80 mm card titled "Measurement request". Top right: a QR code with the tag's printed number under it (MR- and six digits), and a small "Parent MR (lab use)" box: a printed "MR-" followed by six handwritten digit boxes. The handwritten fields are: Job number; # of shots and # of parts (two blanks on one line); Requester; Date run and Date dropped off (one line); and Reason (up to four lines).

Copy what is written, as written: do not correct spelling, expand abbreviations, convert dates or guess at missing values. A field that is blank is null. Read every Reason line and join them with spaces. Job numbers and TSO numbers (such as "T2245-5") are copied character for character.

When you are not confident of a field's handwriting (smudged, ambiguous characters such as 1/7, 0/6, 5/S, written over), still give your best reading but list the field in "unsure"; a person checks those against the photo. When a value is crossed out and rewritten, give the rewritten one and say so in "note". If the photo is not a measurement request tag, set notTag to true and leave the fields null.`;

/** Ask Claude to read the tag. `client` is an Anthropic client (tests pass a fake with the same beta.messages.create). */
export async function readTag({ client, image, mediaType = 'image/jpeg', model = TAG_MODEL }) {
  let res;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await client.beta.messages.create({
        model,
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema: TAG_SCHEMA } },
        system: TAG_SYSTEM,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: 'Read this tag.' },
        ] }],
      });
    } catch (e) {
      return { ok: false, ...apiError(e) };
    }
    // A reply that never matched the schema is thrown away; sending the same request again can succeed.
    if (res.stop_reason !== 'schema_enforcement_failed') break;
  }
  if (res.stop_reason === 'refusal') return { ok: false, code: 'refused', message: (res.stop_details && res.stop_details.explanation) || 'Claude declined to read this photo.' };
  if (res.stop_reason !== 'end_turn') return { ok: false, code: 'unreadable', message: `No usable answer (${res.stop_reason}).` };
  const last = [...res.content].reverse().find((b) => b.type === 'text');
  let reading;
  try { reading = JSON.parse(last ? last.text : ''); } catch { return { ok: false, code: 'unreadable', message: 'The answer was not valid JSON.' }; }
  if (!reading || typeof reading !== 'object') return { ok: false, code: 'unreadable', message: 'Empty answer.' };
  return { ok: true, reading, model: res.model, usage: res.usage ? { input: res.usage.input_tokens, output: res.usage.output_tokens } : null };
}

/** A typed SDK error as a short code and plain words for the Tag photos window. */
export function apiError(e) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { code: 'auth', message: 'The Claude API key was refused. Check it in Settings → Tag photo reading.' };
  if (e instanceof Anthropic.RateLimitError) return { code: 'rate', message: 'Claude is busy (rate limited). The photos are tried again in a few minutes.' };
  if (e instanceof Anthropic.APIConnectionError) return { code: 'network', message: "Claude couldn't be reached from this PC (no internet, or a firewall). The photos are tried again in a few minutes." };
  if (e instanceof Anthropic.APIError) return { code: 'api', message: `Claude API error ${e.status ?? ''}: ${e.message}`.trim() };
  return { code: 'api', message: String((e && e.message) || e) };
}

/** Check a key: looks up the model (a free call, no tokens). */
export async function testKey({ client, model = TAG_MODEL }) {
  try {
    await client.models.retrieve(model);
    return { ok: true, model };
  } catch (e) {
    return { ok: false, ...apiError(e) };
  }
}
