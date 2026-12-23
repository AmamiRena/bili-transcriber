// What the page currently shows. Plain data; modules announce changes through events.js.

export const state = {
  items: [],
  totalMediaBytes: 0,
  selectedKey: null,
  selectedData: null,
  viewMode: "segments",
  searchQuery: "",
  listQuery: "",
  activeSegIdx: -1,
  folders: [],
  folderFilter: "all", // "all", "unfiled" or a folder id
  folderEditing: null, // "new" or the id of the folder being renamed
  defaultAiModel: "",
  defaultTranslationModel: "",
  defaultTargetLanguage: "",
  maxLanguageName: 0,
  aiStatus: {}, // `${key}:${kind}` -> { busy: what is happening } or { error }
  aiTranslated: new Set(), // `${key}:${kind}` of sections switched to their translation
  aiClosed: new Set(), // collapsed sections
  quizDrafts: {}, // question id -> typed answer
  quizStatus: {}, // question id, or created_at of a quiz for Submit all -> { busy } or { error }
};
