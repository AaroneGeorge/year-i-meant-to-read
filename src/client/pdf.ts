// Wires every [data-pdf] button, including ones rendered later (the recap draws itself after load).
// The browser names the saved PDF after document.title, so the title is swapped for the print and put back after.
import "../styles/print.css";

let wired = false;

export function printAsPdf(file: string) {
  const before = document.title;
  if (file) document.title = file;
  const restore = () => {
    document.title = before;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.print();
}

export function wirePdf() {
  if (wired) return;
  wired = true;
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-pdf]");
    if (!b) return;
    e.preventDefault();
    printAsPdf(b.dataset.pdf ?? "");
  });
}
