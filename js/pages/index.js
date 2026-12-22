// Send visitors to sign-in or the dashboard for their stored role.
import { redirectForCurrentSession } from "../core/auth.js";

function init() {
    redirectForCurrentSession();
}

init();
