/* WebGoat in this tab. Starts the v86 emulator, restores the saved machine
   state, connects the console of the machine to the terminal on the page and
   puts the machine on the lab network of the tabs.

   The design is the one of the Kali 32-bit machine of cyber-labs
   (docs/kali-browser/vm.js). What a practice target does not need is left out:
   saving the machine, and files in and out. */
"use strict";
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var statusText = $("status-text"), statusDot = $("status-dot");
  var progress = $("progress"), progressBar = $("progress-bar");
  var buttons = ["btn-web", "btn-full", "btn-reset"].map($);
  var encoder = new TextEncoder();
  var emulator = null, info = null, term = null, fit = null;
  var running = false, begun = false;
  var KIND = "WebGoat", PORT = 8080, PATH = "/WebGoat/login";

  function setStatus(kind, text) {
    statusDot.className = "vm-dot" + (kind ? " " + kind : "");
    statusText.textContent = text;
  }
  function fail(text) { running = false; setStatus("failed", text); progress.hidden = true; }
  function megabytes(n) { return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB"; }

  /* ---------- terminal ---------- */
  function makeTerminal() {
    term = new Terminal({
      fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace',
      fontSize: 15, lineHeight: 1.15, cursorBlink: true, scrollback: 5000,
      theme: { background: "#0d1424", foreground: "#e6ebf5", cursor: "#7fb0ff", selectionBackground: "#2f62e8aa" }
    });
    fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open($("terminal"));
    fit.fit();
    term.onData(function (text) { typeToMachine(text); });
    /* Ctrl+C copies when text is selected and interrupts otherwise. Ctrl+V pastes. */
    term.attachCustomKeyEventHandler(function (e) {
      if (e.type !== "keydown" || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return true;
      if (e.key === "c" && term.hasSelection()) {
        if (navigator.clipboard) navigator.clipboard.writeText(term.getSelection()).catch(function () {});
        term.clearSelection();
        return false;
      }
      if (e.key === "v") return false;
      return true;
    });
    var pending = 0;
    function refit() {
      clearTimeout(pending);
      pending = setTimeout(function () { try { fit.fit(); } catch (e) { /* hidden */ } sendSize(); }, 80);
    }
    window.addEventListener("resize", refit);
    document.addEventListener("fullscreenchange", refit);
    if (window.ResizeObserver) new ResizeObserver(refit).observe($("screen"));
  }
  function sendSize() {
    if (emulator && running) emulator.bus.send("virtio-console0-resize", [term.cols, term.rows]);
  }

  /* Keys and pasted text go to the machine in small pieces, because the
     console of the machine drops input that arrives faster than it reads. */
  var queue = [], pumping = false;
  /* An idle machine rests (nap.js): it wakes for a key, for output, for a command of the page and for a frame that is meant for it. */
  var nap = null, resting = false;
  function touch() { if (nap) nap.touch(); }
  function typeToMachine(text) {
    if (!emulator || !running) return;
    touch();
    var bytes = encoder.encode(text);
    for (var i = 0; i < bytes.length; i += 32) queue.push(bytes.subarray(i, i + 32));
    if (!pumping) { pumping = true; pump(); }
  }
  function pump() {
    var piece = queue.shift();
    if (!piece) { pumping = false; return; }
    emulator.bus.send("virtio-console0-input-bytes", piece);
    setTimeout(pump, queue.length ? 14 : 0);
  }

  /* ---------- control line (ttyS0): a hidden root shell ---------- */
  var waiters = [], sequence = 0;
  function onControlByte(byte) {
    if (!waiters.length) return;
    var c = String.fromCharCode(byte);
    for (var i = waiters.length - 1; i >= 0; i--) {
      var w = waiters[i];
      w.text += c;
      var at = w.text.indexOf(w.tag + "=");
      if (at !== -1 && /=\d+\s/.test(w.text.slice(at + w.tag.length))) {
        waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve({ out: w.text.slice(0, at).trim(), code: parseInt(w.text.slice(at + w.tag.length + 1), 10) });
      }
    }
  }
  function control(command, seconds) {
    return new Promise(function (resolve, reject) {
      var w = { tag: "LABDONE" + (++sequence) + "Z", text: "", resolve: resolve };
      w.timer = setTimeout(function () {
        waiters.splice(waiters.indexOf(w), 1);
        reject(new Error("The machine did not answer."));
      }, (seconds || 20) * 1000);
      waiters.push(w);
      touch();
      emulator.serial0_send(command + "; echo " + w.tag + "=$?\n");
    });
  }

  /* ---------- network between the lab machines in the tabs of this browser ---------- */
  /* Every lab machine that runs in a tab is one machine on a private network,
     10.0.0.0/24. Their Ethernet frames travel between the tabs on a
     BroadcastChannel. No packet leaves the computer and no server is involved.
     A tab holds a browser lock for its machine number while it is open and
     takes the lowest free number, so the first machine is 10.0.0.1. */
  var LOCK = "cyber-labs-machine-", MOST = 20;
  var myNumber = 0, netState = "starting", netTimer = 0, peers = null;
  function address(n) { return "10.0.0." + n; }
  /* Takes the lowest free lock and keeps it until the tab closes. Gives 0
     when the browser has no locks or every lock is taken. */
  function claim(family) {
    if (!navigator.locks || !navigator.locks.request) return Promise.resolve(0);
    return new Promise(function (resolve) {
      var attempt = function (n) {
        if (n > MOST) { resolve(0); return; }
        var held;
        try {
          held = navigator.locks.request(family + n, { ifAvailable: true }, function (lock) {
            if (!lock) { attempt(n + 1); return undefined; }
            resolve(n);
            return new Promise(function () {});   /* kept until the tab closes */
          });
        } catch (e) { resolve(0); return; }
        held.catch(function () { resolve(0); });
      };
      attempt(1);
    });
  }
  function claimNumber() {
    if (myNumber) return Promise.resolve();
    return claim(LOCK).then(function (n) {
      myNumber = n;
      /* A second lock tells the other tabs what kind of machine has this number. */
      if (n) {
        try { navigator.locks.request(LOCK + n + " " + KIND, { mode: "shared" }, function () { return new Promise(function () {}); }).catch(function () {}); }
        catch (e) { /* the other tabs then list the number without its kind */ }
      }
    });
  }
  /* The other lab machines that are open in this browser, as { n, kind }. */
  function otherMachines() {
    if (!navigator.locks || !navigator.locks.query) return Promise.resolve(null);
    return navigator.locks.query().then(function (state) {
      var kinds = {}, found = [];
      (state.held || []).forEach(function (lock) {
        if (lock.name.indexOf(LOCK) !== 0) return;
        var rest = lock.name.slice(LOCK.length), n = parseInt(rest, 10), at = rest.indexOf(" ");
        if (!n || n === myNumber) return;
        if (at === -1) { if (found.indexOf(n) === -1) found.push(n); } else kinds[n] = rest.slice(at + 1);
      });
      return found.sort(function (a, b) { return a - b; }).map(function (n) { return { n: n, kind: kinds[n] || "" }; });
    }).catch(function () { return null; });
  }
  function shopAddress() { return "http://" + address(myNumber) + ":" + PORT + PATH; }
  function showNetwork() {
    var line = $("net");
    if (!line) return Promise.resolve();
    if (!myNumber) { line.textContent = "Network: all 20 machine numbers of this browser are taken, or this browser has no Web Locks. This machine runs without a network."; return Promise.resolve(); }
    return otherMachines().then(function (others) {
      var text = "Network: this is machine " + myNumber + ". ";
      if (netState === "none") text += "It has no network here.";
      else if (netState === "failed") text += "It could not join the other lab machines. Press Start over to try again.";
      else if (netState === "starting") text += "It is joining the network of the lab machines in this browser as " + address(myNumber) + ".";
      else {
        text += "WebGoat is at " + shopAddress() + " on the lab network. ";
        if (!others || !others.length) text += "Open the lab browser, or a Kali or Parrot machine, in this browser to reach it.";
        else text += "Also open in this browser: " + others.map(function (o) { return "machine " + o.n + (o.kind ? " (" + o.kind + ")" : "") + " at " + address(o.n); }).join(", ") + ".";
      }
      line.textContent = text;
      line.className = "vm-net" + (netState === "failed" ? " bad" : "");
      $("web-link").href = "/ctf-terminal/web/#" + address(myNumber) + ":" + PORT + PATH;
      $("fact-try").innerHTML = "Open a Kali or Parrot tab and use the address of this machine there, for example <code>curl -I " + shopAddress() + "</code> or <code>nmap -p " + PORT + " " + address(myNumber) + "</code>.";
      if (running && netState === "ready") setStatus("running", resting ? "The machine rests, to save your processor. WebGoat is at " + address(myNumber) + ", port " + PORT + ", and wakes when something calls it or you type." : "The shop is running. It is machine " + myNumber + " at " + address(myNumber) + ", port " + PORT + ".");
    });
  }
  /* The tabs tell each other that they are there: a new machine says hello and
     the open ones answer. */
  try {
    if (window.BroadcastChannel) {
      peers = new BroadcastChannel("cyber-labs-machines");
      peers.onmessage = function (event) {
        var said = event.data || {};
        if (!said.machine || said.machine === myNumber) return;
        if (said.hello && running) { try { peers.postMessage({ here: true, machine: myNumber }); } catch (e) { /* the channel is closed */ } }
        showNetwork();
      };
    }
  } catch (e) { peers = null; }
  function sayHello() { if (peers) { try { peers.postMessage({ hello: true, machine: myNumber }); } catch (e) { /* the channel is closed */ } } }

  var heldBack = 0, mended = 0;
  /* Two faults of v86 0.5 stop a machine once its network card is in use.
     Both are worked around here, from outside the emulator.

     1. The card shares an interrupt line of the emulated PC with the
        machine's file system. On real hardware a shared line stays active
        until every device on it has been served. v86 lets one device switch
        the line off while the other still waits. That one is then never
        served, and the file system stops. So a device may switch its line
        off only when no other device on the line waits.

     2. The PC has two interrupt chips, and the second reports through line 2
        of the first. When a device asks for service and takes the request
        back before the processor answers (the card's driver does this when
        it sends), the first chip still remembers the request. The processor
        then answers a request that is gone, and the first chip waits for an
        end that never comes: nothing reaches the machine from the second
        chip any more, the card and the file system included. So the stale
        request is dropped, and a chip that waits for nothing is released.

     Returns false when the emulator has changed too much to do this; the
     machine then stays off the network. */
  function steadyInterrupts() {
    var cpu = emulator && emulator.v86 && emulator.v86.cpu, pci = cpu && cpu.devices && cpu.devices.pci;
    if (!pci) return false;
    if (pci.labSteady) return true;
    if (typeof pci.lower_irq !== "function" || typeof pci.raise_irq !== "function" || !pci.devices || !pci.device_spaces || !pci.isa_bridge_space8 ||
        typeof cpu.device_lower_irq !== "function" || typeof cpu.device_raise_irq !== "function" ||
        typeof cpu.get_pic_addr_master !== "function" || typeof cpu.get_pic_addr_slave !== "function" || !cpu.wasm_memory) return false;
    var lineOf = function (id) {
      var space = pci.device_spaces[id];
      return space ? pci.isa_bridge_space8[96 + ((space[15] >> 8 & 255) + (id >> 3 & 255) - 2 & 3)] : -1;
    };
    var waits = function (device) {
      if (typeof device.isr_status === "number") return device.isr_status !== 0;   /* a virtio device */
      if (typeof device.imr === "number" && typeof device.isr === "number") return (device.imr & device.isr) !== 0;   /* the network card */
      return false;
    };
    var ids = [];
    for (var i = 0; i < pci.devices.length; i++) if (pci.devices[i]) ids.push(i);

    /* 1. A shared line stays on while another device on it waits. */
    var lower = pci.lower_irq;
    pci.lower_irq = function (id) {
      var line = lineOf(id);
      for (var k = 0; k < ids.length; k++) {
        if (ids[k] !== id && lineOf(ids[k]) === line && waits(pci.devices[ids[k]])) { heldBack++; return; }
      }
      lower.call(pci, id);
    };

    /* 2. The state of a chip is 13 bytes in the emulator's memory:
          byte 0 lines switched on, 2 in service, 3 requested, 11 level of the lines. */
    var chip = function (place) { return new Uint8Array(cpu.wasm_memory.buffer, place, 13); };
    var mend = function () {
      var first = chip(cpu.get_pic_addr_master()), second = chip(cpu.get_pic_addr_slave());
      if ((first[2] & 4) && second[2] === 0) { first[2] &= ~4; mended++; }                              /* waits for an end that never comes */
      if ((first[3] & 4) && !(first[11] & 4) && (second[3] & second[0]) === 0) first[3] &= ~4;     /* remembers a request that is gone */
    };
    var lowerLine = cpu.device_lower_irq, raiseLine = cpu.device_raise_irq;
    cpu.device_lower_irq = function (irq) { lowerLine.call(cpu, irq); if (irq >= 8) mend(); };
    cpu.device_raise_irq = function (irq) { if (irq >= 8) mend(); raiseLine.call(cpu, irq); };
    /* A last net for the same state reached on a path that does not pass here:
       release the chip, then let the waiting devices ask again. */
    setInterval(function () {
      if (!running) return;
      var before = mended;
      mend();
      if (mended !== before) for (var k = 0; k < ids.length; k++) if (waits(pci.devices[ids[k]])) pci.raise_irq(ids[k]);
    }, 250);
    pci.labSteady = true;
    return true;
  }

  /* The saved state holds a network card whose address differs from the one
     the emulator gives this tab, so the driver is loaded again. Then the
     machine takes its address and learns the names machine1, machine2 and so on. */
  function joinNetwork() {
    if (!window.BroadcastChannel || !myNumber) { netState = "none"; return showNetwork(); }
    if (!steadyInterrupts()) { netState = "failed"; return showNetwork(); }
    netState = "starting";
    showNetwork();
    /* arp_notify makes the machine announce its card when the card comes up. A tab that takes
       over a number has another card address than the tab that had the number before. */
    return control(
      "sysctl -q -w net.ipv4.conf.all.arp_notify=1; " +
      "modprobe -r ne2k_pci 2>/dev/null; modprobe ne2k_pci; " +
      /* The card needs a moment to appear, and the system may then give it another name. On a slow computer
         that takes longer than a fixed wait: look until the card is there and its name has settled. */
      "I=; for k in $(seq 1 80); do udevadm settle -t 3 2>/dev/null; I=$(ls /sys/class/net | grep -v '^lo$' | head -n 1); [ -n \"$I\" ] && [ -e \"/sys/class/net/$I\" ] && break; sleep 0.5; done; test -n \"$I\" && " +
      "ip addr flush dev \"$I\" && ip addr add " + address(myNumber) + "/24 dev \"$I\" && ip link set \"$I\" up && " +
      /* A scan of the machine's own address by a root program goes out through a socket tied to "lo".
         A second route for the same address on "lo" lets the machine reach itself that way. */
      "{ ip route flush table local proto static dev lo 2>/dev/null; ip route prepend local " + address(myNumber) + " dev lo table local src " + address(myNumber) + " proto static; true; } && " +
      "{ grep -q '^# Lab machines' /etc/hosts || { echo '# Lab machines in the tabs of this browser'; for i in $(seq 1 " + MOST + "); do echo \"10.0.0.$i machine$i\"; done; } >> /etc/hosts; }", 240)
      .then(function (r) { netState = r.code === 0 ? "ready" : "failed"; })
      .catch(function () { netState = "failed"; })
      .then(function () { sayHello(); return showNetwork(); });
  }

  /* ---------- size of the translated blocks ---------- */
  /* The emulator turns the machine code that runs often into WebAssembly, by default up to three pages of
     memory in one block. Chrome and Edge run a new block slowly until they have optimized it, and a big
     block takes them long. With one page for a block, new work in the machine got going sooner there, and
     nothing was slower in Firefox or WebKit (measured on the 32-bit Kali machine of cyber-labs, the same
     emulator). ?blocks=3 in the address gives the old size, for a
     comparison. */
  function smallBlocks() {
    try {
      var pages = Number((/[?&]blocks=(\d+)/.exec(location.search) || [])[1]) || 1;
      emulator.v86.cpu.wm.exports.set_jit_config(1, pages);
    } catch (e) { /* an emulator without this setting stays as it is */ }
  }

  /* ---------- start ---------- */
  function start() {
    emulator = new V86({
      wasm_path: "v86/v86.wasm",
      bios: { url: "v86/seabios.bin" },
      vga_bios: { url: "v86/vgabios.bin" },
      memory_size: info.memory_mb * 1048576,
      vga_memory_size: info.vga_memory_mb * 1048576,
      filesystem: { baseurl: "image/flat/" },
      /* The id in the address keeps a cached state from an older image out. */
      initial_state: { url: "image/" + info.state + "?v=" + encodeURIComponent(info.id) },
      virtio_console: true,
      screen_dummy: true,
      disable_speaker: true,
      /* One network for the lab machines in the tabs of this browser: see the network part above. */
      net_device: window.BroadcastChannel ? { relay_url: "inbrowser" } : undefined,
      autostart: true
    });
    emulator.add_listener("download-progress", function (e) {
      if (!e.file_name || e.file_name.indexOf(info.state) === -1) return;
      progress.hidden = false;
      var total = e.total || info.state_bytes;
      if (total) progressBar.style.width = Math.min(100, 100 * e.loaded / total) + "%";
      setStatus("", "Getting the machine: " + megabytes(e.loaded) + (total ? " of " + megabytes(total) : "") + ".");
    });
    emulator.add_listener("download-error", function () {
      fail("A file failed to download. Check your connection and reload the page.");
    });
    emulator.add_listener("emulator-loaded", function () {
      progressBar.style.width = "100%";
      if (!running) setStatus("", "Starting the machine.");
    });
    emulator.add_listener("serial0-output-byte", onControlByte);
    emulator.add_listener("virtio-console0-output-bytes", function (bytes) { touch(); term.write(bytes); });
    /* a frame for this machine alone, an answer of this machine to one other machine, or the question who has its address */
    var forMe = function (frame, at) { return frame.length >= at + 4 && frame[at] === 10 && frame[at + 1] === 0 && frame[at + 2] === 0 && frame[at + 3] === myNumber; };
    /* The frames of the other tabs come over the channel of the lab network. The emulator has its own listener
       there and hands them to the card. This second listener only looks whether a frame is meant for this
       machine, and wakes the machine then, at once and not at its next moment of running. */
    try {
      var wire = new BroadcastChannel("v86-inbrowser-0");
      wire.onmessage = function (ev) {
        var frame = ev.data;
        if (!frame || !(frame.length >= 34)) return;
        var type = (frame[12] << 8) | frame[13];
        if ((type === 0x0800 && forMe(frame, 30)) || (type === 0x0806 && forMe(frame, 38))) touch();
      };
    } catch (e) { /* no channel, so no lab network: nothing to wake for */ }
    emulator.add_listener("net0-send", function (frame) { if (frame && frame.length >= 14 && !(frame[0] & 1)) touch(); });
    emulator.add_listener("emulator-started", function () {
      if (!begun) { begun = true; smallBlocks(); afterStart(); }
    });
  }

  function afterStart() {
    running = true;
    /* WebGoat does work of its own now and then, so only keys, output and frames count here, not how busy the machine is.
       ?awake keeps the machine running. */
    if (!/[?&]awake\b/.test(location.search) && window.labNap) {
      var wanted = /[?&]rest=(\d+)/.exec(location.search);
      nap = window.labNap(emulator, { idleMs: wanted ? Number(wanted[1]) * 1000 : 45000, graceMs: wanted ? 0 : 30000, busyPerSecond: Infinity, onChange: function (now) { resting = now; showNetwork(); } });
    }
    progress.hidden = true;
    setStatus("running", "The machine is running. It is joining the lab network.");
    buttons.forEach(function (b) { b.disabled = false; });
    term.reset();
    term.writeln("\x1b[1mOWASP WebGoat, running on a small Linux inside this browser tab\x1b[0m");
    term.writeln("  WebGoat listens on port " + PORT + (myNumber ? " of " + address(myNumber) : "") + ". Open it with the lab browser, or from a Kali or Parrot tab.");
    term.writeln("  lab-info      what this machine is and how to reach WebGoat");
    term.writeln("  There is no internet. Closing the tab erases every change.");
    term.writeln("");
    fit.fit();
    sendSize();
    /* A restored machine still has the clock of the moment it was saved. The second
       setting lets ping work without sudo. */
    control("date -s @" + Math.floor(Date.now() / 1000) + " >/dev/null; sysctl -q -w net.ipv4.ping_group_range='0 2147483647'").catch(function () {});
    joinNetwork();
    if (!netTimer) {
      netTimer = setInterval(showNetwork, 5000);
      document.addEventListener("visibilitychange", showNetwork);
      window.addEventListener("focus", showNetwork);
    }
    /* The new size makes the shell draw its prompt. If the size happened to be
       the same as before, nothing is drawn, so press Enter for the visitor. */
    setTimeout(function () {
      var buffer = term.buffer.active, line = buffer.getLine(buffer.baseY + buffer.cursorY);
      if (!line || !line.translateToString(true).trim()) typeToMachine("\r");
      term.focus();
    }, 900);
  }

  $("btn-full").addEventListener("click", function () {
    var screen = $("screen");
    if (document.fullscreenElement) document.exitFullscreen(); else if (screen.requestFullscreen) screen.requestFullscreen();
    term.focus();
  });
  $("btn-reset").addEventListener("click", function () { location.reload(); });
  $("btn-web").addEventListener("click", function () { window.open($("web-link").href, "_blank", "noopener"); });

  if (!window.WebAssembly || !window.V86 || !window.Terminal) { fail("This browser cannot run the machine. Use a current Chrome, Edge, Firefox or Safari."); return; }
  fetch("image/info.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("no image"); return r.json(); })
    .then(function (data) {
      info = data;
      $("built").textContent = "Image: " + info.application + " on Java " + info.java + ", " + info.system + ", Linux " + info.kernel + ". Built " + info.built + ".";
      makeTerminal();
      return claimNumber();
    })
    .then(function () { showNetwork(); start(); })
    .catch(function () { fail("The machine image is not on this site yet."); });

  /* for the tests */
  window.labMachine = {
    kind: KIND,
    get emulator() { return emulator; },
    isRunning: function () { return running; },
    terminal: function () { return term; },
    type: function (text) { typeToMachine(text); },
    control: control,
    nap: function () { return nap ? nap.state() : null; },
    network: function () { return { machine: myNumber, address: address(myNumber), state: !myNumber ? "none" : netState === "ready" ? "ready" : netState === "failed" || netState === "none" ? "failed" : "waiting", heldBack: heldBack, mended: mended }; }
  };
})();
