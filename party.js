// Buyer / seller page. The link looks like /party.html#d=<dealId>&t=<token>.
// The token is in the URL fragment so it is never sent to the server in a request line or logs.
(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get("d"), token = params.get("t");
  const $ = s => document.getElementById(s);
  const showError = m => { $("error").textContent = m || ""; };
  let timer = null;
  function paint(deal) {
    $("loading").hidden = true;
    $("role").hidden = false; $("role").textContent = "आप हैं: " + ZP.ROLE_HI[deal.you] + " (version " + deal.version + ")";
    $("state").hidden = false; $("state").textContent = ZP.STATUS_HI[deal.status] || deal.status;
    $("note").hidden = false; $("note").textContent = ZP.noteText(deal);
    $("approvals").innerHTML = ""; $("approvals").appendChild(ZP.approvalsEl(deal));
    // do not rebuild the form while someone is typing in it
    const active = document.activeElement;
    if (!($("controls").contains(active) && active.tagName === "INPUT")) ZP.controls($("controls"), deal, token, paint, showError);
    if (deal.status !== "pending" && timer) { clearInterval(timer); timer = null; }
  }
  async function load() {
    try { paint((await ZP.api("GET", "/api/deals/" + encodeURIComponent(id), token)).deal); showError(""); }
    catch (e) { $("loading").hidden = true; showError(e.message); }
  }
  if (!id || !token) { $("loading").hidden = true; showError(ZP.ERR.not_found); return; }
  load();
  timer = setInterval(load, 4000);
})();
