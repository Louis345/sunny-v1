/** SANDBOX ONLY entry: web/closet-sandbox.html (dev server from vite.closet-sandbox.config.ts). */
import { createRoot } from "react-dom/client";
import { ClosetSandbox } from "./ClosetSandbox";

// No StrictMode: its doubled first effect would send her opening reaction twice (a paid call when talk is live).
createRoot(document.getElementById("root")!).render(<ClosetSandbox />);
