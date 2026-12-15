import "../styles/app.css";
import type { PasteResponse } from "../shared/sample-types.ts";
import { wirePaste } from "./paste.ts";

const data: { tenTitles?: string; recordedPaste?: PasteResponse } = JSON.parse(document.getElementById("data")?.textContent ?? "{}");
wirePaste({ tenTitles: data.tenTitles, recorded: data.recordedPaste });
