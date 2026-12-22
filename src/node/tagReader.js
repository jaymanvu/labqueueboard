// Reads a photo of one or more filled-in measurement request (MR) tags with Claude (main process only: the API key never
// reaches the page). The page sends a JPEG it has already scaled down; this returns the fields as written.
//   readTag({client, image, mediaType, crops}) -> {ok: true, reading: {tags: [...], note}, model, usage} | {ok: false, code, message}
// codes: 'auth' (bad key), 'rate' (rate limited), 'network', 'refused', 'unreadable' (no usable answer), 'api'.
import Anthropic from '@anthropic-ai/sdk';

export const TAG_MODEL = 'claude-opus-5-6';

const text = { anyOf: [{ type: 'string' }, { type: 'null' }] };
const TAG_ITEM = {
  type: 'object',
  additionalProperties: false,
  required: ['mrNumber', 'where', 'jobNumber', 'shots', 'parts', 'requester', 'dueDate', 'dueDateIso', 'dateRun', 'dateDroppedOff', 'reason', 'parentMr', 'unsure', 'note'],
  properties: {
    mrNumber: { ...text, description: 'The printed tag number under this tag\'s QR code, e.g. "MR-000123"' },
    where: { ...text, description: 'Where this tag is in the whole photo, in a few words, e.g. "top left", "lower tag"' },
    jobNumber: text,
    shots: text,
    parts: text,
    requester: text,
    dueDate: { ...text, description: 'The Due date as written' },
    dueDateIso: { ...text, description: 'The Due date as YYYY-MM-DD, only when the written date can mean just one day (a four-digit year first, or the month written as a word, or a day above 12); null when it is blank or could be read two ways, such as 12/11' },
    dateRun: text,
    dateDroppedOff: text,
    reason: { ...text, description: 'All the Reason lines, joined with spaces' },
    parentMr: { ...text, description: 'The handwritten digits in the Parent MR boxes, as written, or null when the boxes are empty' },
    unsure: {
      type: 'array',
      items: { type: 'string', enum: ['mrNumber', 'jobNumber', 'shots', 'parts', 'requester', 'dueDate', 'dateRun', 'dateDroppedOff', 'reason', 'parentMr'] },
      description: 'Fields whose handwriting you could not read with confidence',
    },
    note: { ...text, description: 'Anything a person checking this tag should know (crossed-out values, writing outside the boxes); null when nothing' },
  },
};
export const TAG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['tags', 'note'],
  properties: {
    tags: { type: 'array', items: TAG_ITEM, description: 'One entry for every measurement request tag in the photo; empty when there is none' },
    note: { ...text, description: 'Anything about the photo as a whole a person should know; null when nothing' },
  },
};

export const TAG_SYSTEM = `You read photos of measurement request tags for a metrology lab, so the lab can add each request to its work queue. One photo can show one tag or several tags laid out together.

Each tag is a printed 100 x 80 mm card titled "Measurement request". Top right: a QR code with the tag's printed number under it (MR- and six digits), and a small "Parent MR (lab use)" box: a printed "MR-" followed by six handwritten digit boxes. The handwritten fields are: Job number; # of shots and # of parts (two blanks on one line); Requester; Due date; Date run and Date dropped off (one line); and Reason (up to four lines; three on newer tags, which added Due date).

You get the whole photo first, then a straightened close-up of each tag whose QR code was found, labelled with the number in that QR code. Return one entry in "tags" for every tag you can see in the whole photo, including any tag without a close-up. Read the handwriting from the close-up when there is one. "mrNumber" is the printed number under that tag's QR code.

Copy what is written, as written: do not correct spelling, expand abbreviations, convert dates or guess at missing values. The one exception is "dueDateIso": the Due date as a calendar date, given only when the written date cannot mean two different days; otherwise null, and a person sets it. Assume the current year when the year is left out and the month is written as a word. A field that is blank is null. Read every Reason line and join them with spaces. Job numbers and TSO numbers (such as "T2245-5") are copied character for character. In the Parent MR boxes, copy the digits as written (for example "2" when only the last box has a 2).

When you are not confident of a field's handwriting (smudged, ambiguous characters such as 1/7, 0/6, 5/S, written over), still give your best reading but list the field in "unsure"; a person checks those against the photo. When a value is crossed out and rewritten, give the rewritten one and say so in "note". If the photo shows no measurement request tag, return an empty "tags".`;

/**
 * Ask Claude to read the tags in a photo: the whole photo, then a close-up of each tag whose QR code was found
 * (crops: [{mr, jpeg}]). `client` is an Anthropic client (tests pass a fake with the same beta.messages.create).
 */
export async function readTag({ client, image, mediaType = 'image/jpeg', crops = [], model = TAG_MODEL }) {
  const img = (data, type) => ({ type: 'image', source: { type: 'base64', media_type: type, data } });
  const content = [
    { type: 'text', text: 'The whole photo:' }, img(image, mediaType),
    ...crops.flatMap((c) => [{ type: 'text', text: `Close-up of the tag whose QR code reads ${c.mr}:` }, img(c.jpeg, 'image/jpeg')]),
    { type: 'text', text: crops.length ? `Read every tag in the photo (${crops.length} found by their QR codes).` : 'Read every tag in the photo (no QR code was found by the app).' },
  ];
  let res;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema: TAG_SCHEMA } },
        system: TAG_SYSTEM,
        messages: [{ role: 'user', content }],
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
  if (!reading || typeof reading !== 'object' || !Array.isArray(reading.tags)) return { ok: false, code: 'unreadable', message: 'Empty answer.' };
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
