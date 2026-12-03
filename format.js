// Formatting helpers shared by the Strava bar and the run panel (isolated world).
(() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (n) => String(n).padStart(2, "0");

  // Split seconds into whole hours, minutes, seconds.
  function hms(totalSeconds) {
    const s = Math.round(totalSeconds);
    return { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
  }

  window.RoggerFormat = {
    hms,
    pad,
    // 463 -> "7:43"
    pace(secondsPerMile) {
      if (secondsPerMile == null) return "–";
      const { h, m, s } = hms(secondsPerMile);
      return `${h * 60 + m}:${pad(s)}`;
    },
    // 2875 -> "47:55", 3725 -> "1:02:05"
    duration(seconds) {
      const { h, m, s } = hms(seconds);
      return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
    },
    // 6.2137 -> "6.21"
    miles(mi) {
      return Number(mi).toFixed(2);
    },
    // "2026-11-12T07:14:00" -> "Nov 12"  (local time as Strava reports it; no timezone math)
    shortDate(isoLocal) {
      const [, month, day] = isoLocal.slice(0, 10).split("-").map(Number);
      return `${MONTHS[month - 1]} ${day}`;
    },
    // "2026-11-12T07:14:00" -> "2026.11.12"  (rogger's date field format)
    roggerDate(isoLocal) {
      return isoLocal.slice(0, 10).replace(/-/g, ".");
    },
  };
})();
