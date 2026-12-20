// Starts the page.

import "./folders.js";
import "./sidebar.js";
import "./submit.js";
import "./viewer.js";
import { refreshList } from "./library.js";
import { loadConfig } from "./settings.js";

await loadConfig();
await refreshList();
