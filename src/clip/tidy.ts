import { BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output, WEBM, WebMOutputFormat } from 'mediabunny';

/** Recorders leave out the duration (WebM) or write fragments (MP4). Same packets, proper file. */
export async function tidy(raw: Blob, webm: boolean): Promise<Blob> {
  const target = new BufferTarget(), input = new Input({ source: new BlobSource(raw), formats: [MP4, WEBM] }), output = new Output({ target, format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  await (await Conversion.init({ input, output })).execute(); return new Blob([target.buffer!], { type: raw.type });
}
