/* Lets a machine rest when nobody uses it.

   An emulated machine costs processor time even when it does nothing: its clock
   interrupts it 100 to 250 times a second, and the emulator has to wake for each
   one. With several machines open that adds up, and it is what makes a laptop
   hot and slow during a lab.

   So the page watches the machine. When the machine has run almost nothing for
   a while, and no key, no output and no network frame came or went, the page
   stops the emulator. From then on it lets the machine run for a moment every
   four seconds, so that the machine keeps its time. The machine wakes at once
   when a key is pressed or when a frame arrives for it. The page chooses
   whether work that the machine starts by itself wakes it too.

   While it rests, the timers inside the machine run late. That is why this is
   for target machines, where nobody waits for a timed job.

   usage:  const nap = labNap(emulator, { onChange(resting) { ... } });
           nap.touch()     something happened: stay awake, or wake up
   The page calls touch() for keys, output and frames. */
(function () {
  "use strict";
  /* A clock that keeps its pace in a background tab: timers of a page are slowed down there, those of a worker are not. */
  function metronome(everyMs, tick) {
    try {
      var source = "setInterval(function () { postMessage(0); }, " + everyMs + ");";
      var worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
      worker.onmessage = tick;
      return;
    } catch (e) { /* no workers here: the timer of the page */ }
    setInterval(tick, everyMs);
  }
  window.labNap = function (emulator, options) {
    var o = options || {};
    var idleMs = o.idleMs || 45000;                 /* this long without anything before the machine rests */
    var everyMs = o.everyMs || 4000;                /* while it rests: a moment of running this often */
    var momentMs = o.momentMs || 100;               /* how long such a moment is */
    var busyPerSecond = o.busyPerSecond || 10e6;    /* instructions: an idle machine runs 1 to 2 million a second, a working one over 100 million.
                                                       Infinity: only keys, output and frames keep the machine awake, not work of its own */
    var graceMs = o.graceMs || 0;                   /* no rest this long after the start: the machine may still be starting its services */
    var onChange = o.onChange || function () {};
    var active = performance.now() + graceMs, resting = false, inMoment = false, momentAt = 0, restedAt = 0;
    var count = 0, rate = 0, ticks = 0, rests = 0, on = true;
    function counter() { try { return emulator.get_instruction_counter() >>> 0; } catch (e) { return 0; } }
    function wake() {
      if (!resting) return;
      resting = false; inMoment = false;
      emulator.run();
      count = counter();
      onChange(false);
    }
    function touch() { active = Math.max(active, performance.now()); wake(); }
    function rest() { resting = true; inMoment = false; rests++; restedAt = performance.now(); emulator.stop(); onChange(true); }
    metronome(50, function () {
      var now = performance.now();
      if (!on) return;
      if (!resting) {
        if (++ticks % 20) return;                   /* once a second */
        if (!emulator.is_running()) return;
        var c = counter(); rate = (c - count) >>> 0; count = c;
        if (rate > busyPerSecond) active = Math.max(active, now);
        if (now - active > idleMs) rest();
        return;
      }
      if (inMoment) {
        if (now - momentAt < momentMs) return;
        var did = (counter() - count) >>> 0;
        if (did > busyPerSecond * momentMs / 1000 * 3) { touch(); return; }     /* the machine found work of its own */
        inMoment = false; restedAt = now;
        emulator.stop();
        return;
      }
      if (now - restedAt >= everyMs) { count = counter(); momentAt = now; inMoment = true; emulator.run(); }
    });
    return {
      touch: touch,
      /** Switch the resting off or on, for example while the machine starts. */
      enable: function (yes) { on = !!yes; if (!on) wake(); else active = performance.now(); },
      state: function () { return { resting: resting, rests: rests, rate: rate, idleFor: Math.max(0, Math.round((performance.now() - active) / 1000)) }; }
    };
  };
})();
