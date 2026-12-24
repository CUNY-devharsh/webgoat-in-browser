# OWASP WebGoat in a browser tab

[OWASP WebGoat](https://owasp.org/www-project-webgoat/) is a web application that was made insecure on purpose. Its lessons explain a weakness and then let you try it. This repository puts it in a browser tab: no install, no account, no Docker, no virtual machine program.

Open it here: https://cuny-devharsh.github.io/webgoat-in-browser/

It is a target for the lab machines of [cyber-labs](https://github.com/CUNY-devharsh/cyber-labs). Open this page and the lab browser, or a Kali or Parrot machine, in the same browser. They reach WebGoat over the private network between the tabs.

- It is WebGoat 2023.8 with WebWolf, on Java 17, on a small 32-bit Debian 12. An emulator runs that machine inside the page. No file of WebGoat is changed.
- The page starts the machine from a saved moment, so WebGoat is running a few seconds after the download ends. The download is about 95 MB, and the files of the system come when the machine reads them.
- Every lab machine in the browser gets a number. Machine N has the address `10.0.0.N`. WebGoat listens on port 8080 of that address, at `/WebGoat`, and WebWolf on port 9090, at `/WebWolf`.
- Nothing is kept. Each time the page loads, WebGoat is back at its saved moment, with no users.

## Use it

1. Open the page. Wait until it says that the machine is running and names its address.
2. Press Open WebGoat in the lab browser. A new tab opens with the sign-in page of WebGoat.
3. Choose "register yourself as a new user" and make up a name and a password. The user exists only in this tab.
4. Wait for the start page. The first time it needs about a minute and a half. Then choose a lesson from the menu.

From a Kali or Parrot tab in the same browser, use the address of the machine, for example `curl -I http://10.0.0.2:8080/WebGoat/login` or `nmap -p 8080,9090 10.0.0.2`.

The terminal on the page is a shell on the machine, signed in as the user `lab`, who may use `sudo`. `lab-info` says what runs. The log of WebGoat is `/var/log/webgoat.log`.

## What it is not

- It is not on the internet, and it cannot reach the internet. Lessons that need the internet do not work.
- It is not fast. An emulator runs the machine inside the page. A page of WebGoat needs seconds, and anything WebGoat does for the first time needs longer, because Java has to load that code first: the start page after signing up about a minute and a half, a first lesson about half a minute.
- It is not the newest WebGoat. See the next section.
- Links from WebGoat to WebWolf name the address `0.0.0.0`. Put the address of the machine in its place, with port 9090.
- The lab browser has no https and no WebSockets.
- It keeps nothing. Closing the tab erases every user and every solved lesson.

## Why WebGoat 2023.8 and not the newest

The emulator, v86, is a 32-bit PC. WebGoat needs Java, and the newest Java that Debian 12 has for 32-bit PCs is 17. WebGoat 2023.8 is the last release that runs on Java 17: the releases from 2025 on need Java 23 or newer.

## The network between tabs

The lab machines of cyber-labs, parrot-in-browser, metasploitable-in-browser and the CTF Terminal send their Ethernet frames to each other on a BroadcastChannel of the browser. Each tab holds a machine number, and number N has the address `10.0.0.N`. The page gives the machine its address through a control line that the visitor does not see (`docs/vm.js`).

## How it is built

`machine/build.sh` does all of it.

1. `machine/Dockerfile` builds the system for 32-bit: Debian 12 with its kernel, Java 17 from Debian, and `webgoat-2023.8.jar` from the WebGoat project on GitHub, checked against its SHA-256. The build unpacks that archive into its 157 libraries and the classes of WebGoat, and WebGoat starts from the unpacked folder (`java -cp /opt/webgoat/app org.springframework.boot.loader.JarLauncher`, the way Spring Boot starts an unpacked archive). The page fetches a file of the machine whole when the machine reads it, so a visitor's browser now fetches only the libraries WebGoat reads, and no file of the site is over the 100 MB that GitHub allows: as one file the archive was 105 MB after packing. No file of WebGoat is changed by this. The build starts WebGoat once on the build computer and asks it for its pages, as a check.
2. The files of that system are packed one by one for the emulator. The page fetches a file when the machine reads it.
3. `machine/build-state.mjs` starts the machine once in the emulator, under Node.js, and waits until WebGoat and WebWolf answer. That takes about 20 minutes: Java loads and runs thousands of classes on an emulated processor. It then asks for the first pages, and saves the state of the machine. The page starts from that saved moment.

How WebGoat is started is in `machine/rootfs/etc/systemd/system/webgoat.service`:

- `WEBGOAT_HOST=0.0.0.0` and `WEBWOLF_HOST=0.0.0.0`, two settings of WebGoat, so that it answers on the network of the machine and not only to the machine itself.
- `-XX:TieredStopAtLevel=1`: Java uses its quick compiler only. On a 32-bit PC outside the emulator, WebGoat then starts as fast as with both compilers (19 seconds) and needs less memory (307 MB instead of 360 MB). With no compiler at all (`-Xint`) the start took 146 seconds there.
- `-XX:+UseSerialGC -XX:CICompilerCount=1`: the machine has one processor.
- `-Xmx256m`: the most memory WebGoat may use for its data.

The machine has 768 MB of memory, of which about 360 MB are in use. The saved moment is about 89 MB packed, and the file store about 220 MB, of which a visitor's browser fetches only what the machine reads.

## Tests

```
cd tools && npm ci && cd ..
bash machine/build.sh /tmp/site            # about 40 minutes, needs Docker
node tools/test/site.test.mjs /tmp/site
```

`tools/test/site.test.mjs` opens the built site in a browser beside the published CTF Terminal: the machine starts from its saved moment and takes its address, the terminal works, the CTF Terminal pings it, the lab browser opens the sign-in page of WebGoat with its style sheets and the page for a new user, WebGoat refuses a sign-in with a name that does not exist with its own message, WebWolf answers on its port, and Start over works. The test registers no user. Its head comment lists the steps.

## What was tested

On December 23, 2026 (UTC), in Chrome 159 on a Linux test computer with two cores, on a local build:

| Check | Result |
| --- | --- |
| `tools/test/site.test.mjs` | 21 of 21. The machine ran 2.4 seconds after the page was opened and was on the network after 9 seconds |
| The sign-in page of WebGoat in the lab browser | There after 4 seconds |
| The page for a new user | 3 seconds |
| A refused sign-in | 18 seconds the first time, under a second inside the machine afterwards. 10 seconds on the build with the unpacked archive |
| A new user signs up (a made-up user, by hand, outside the test): the start page with the menu of lessons | 88 seconds. 66 seconds on the build with the unpacked archive |
| The first lesson after that, HTTP Basics | 27 seconds |
| Memory of the tab | 1,040 MB 40 seconds after the start, 1,230 MB a minute later. With the unpacked archive 1,100 MB and 1,150 MB: the tab no longer fetches the whole archive |
| The one start of WebGoat in the emulator, during the build | WebGoat answered 19 minutes after the build began. With the unpacked archive after 13 minutes |
| Pages asked from inside the machine during the build | Sign-in page 0.9 to 2.6 seconds, style sheets 0.3 to 0.9 seconds, the page for a new user 1.9 to 3.4 seconds, the sign-in page of WebWolf 3.2 to 5.3 seconds |
| The workflow on GitHub, first run | The machine was built in 20 minutes and passed the site test on the runner, and then the publishing step refused the site: the archive of WebGoat was one file of 105 MB. That is why the archive is unpacked now, and why `machine/build.sh` stops early when a file is over 95 MB |
| `tools/test/site.test.mjs` on a local build with the unpacked archive | 21 of 21. The machine ran 2.3 seconds after the page was opened and was on the network after 8 seconds; the sign-in page was there after 3 seconds |
| The workflow on GitHub, second run, with the unpacked archive | Passed in 14 minutes 11 seconds; the machine was built in 11 minutes 44 seconds, where the first run had needed 19 minutes 53 seconds. The saved moment it made is 94.9 MB, 4.7 MB under the limit that `machine/build-state.mjs` sets |
| `tools/test/site.test.mjs` against the published site, in Chrome 159 | 21 of 21. The machine ran 5 seconds after the page was opened and was on the network after 12 seconds; the sign-in page was there after 2 seconds, and a refused sign-in was answered after 14 seconds |
| The published site in Edge 159, Firefox and WebKit (the engine of Safari), each from Playwright on Linux | 21 of 21 in each. The machine ran after 2 to 7 seconds and was on the network after 6 to 11 seconds; the sign-in page was there after 2 seconds |
| Safari on a Mac, and a phone | Not tested yet |

## Files

| Path | What it is |
| --- | --- |
| `docs/index.html`, `docs/vm.js` | The page |
| `docs/nap.js` | Lets the idle machine rest |
| `machine/Dockerfile`, `machine/rootfs/` | The system of the machine |
| `machine/build.sh` | The whole build |
| `machine/tools/` | Packs the files of the system for the emulator |
| `machine/build-state.mjs` | Starts the machine once and saves its state |
| `tools/serve.mjs`, `tools/test/site.test.mjs` | The test server and the test |

The build puts the emulator into `docs/v86/`, the terminal into `docs/xterm/` and the image into `docs/image/`. Those are not in the repository.

## Credits

WebGoat is made by the OWASP WebGoat project (https://owasp.org/www-project-webgoat/, https://github.com/WebGoat/WebGoat). The emulator is v86 by Fabian Hemmer and its contributors. The full list, with the licenses and the place of each source, is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

Copyright (C) 2026 Devharsh Trivedi

This program is free software; you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation; either version 2 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

The full text is in [LICENSE](LICENSE). The short name of this license is `GPL-2.0-or-later`.

This license covers the files written for this project. The published site also contains software by other people, under their own licenses. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists it.

## How to cite

Press Cite this repository on the GitHub page of this repository. GitHub builds the citation from [CITATION.cff](CITATION.cff).

In plain text:

Devharsh Trivedi. OWASP WebGoat in a browser tab. 2026. https://github.com/CUNY-devharsh/webgoat-in-browser

This project is a course resource. It is not an official website of LaGuardia Community College or CUNY. It is an unofficial copy for teaching: the OWASP Foundation did not make this site and does not endorse it.
