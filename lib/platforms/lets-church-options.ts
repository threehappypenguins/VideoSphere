/** Series option returned to the draft editor. */
export interface LetsChurchSeriesOption {
  id: string;
  title: string;
  visibility: string;
  uploadCount: number;
}

/** Speaker option returned to the draft editor and mapping UI. */
export interface LetsChurchSpeakerOption {
  id: string;
  name: string;
  slug: string;
}
