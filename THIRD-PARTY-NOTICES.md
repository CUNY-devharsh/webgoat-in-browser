# Third-party software

The files written for this project are under the GNU General Public License, version 2 or later. See [LICENSE](LICENSE).

The site this repository publishes also contains software by other people. This file names that software, who made it, and its license.

## What the site hands to a visitor

| Software | Used for | By | License | Source |
| --- | --- | --- | --- | --- |
| OWASP WebGoat 2023.8 with WebWolf (`webgoat-2023.8.jar`, SHA-256 `43a76e3e478d7db23c2be91005dc744a5b2fad19902ef6fa4c6af7013b9b50d9`) | The practice web application | Bruce Mayhew, Nanne Baars and the OWASP WebGoat contributors | GNU GPL version 2 or later. The file also holds the libraries WebGoat is built on, such as the Spring Framework (Apache License 2.0), each under its own license | https://github.com/WebGoat/WebGoat |
| OpenJDK 17 for 32-bit PCs, the package `openjdk-17-jre-headless` of Debian 12 | Runs WebGoat | Oracle and the OpenJDK contributors; packaged by Debian | GNU GPL version 2 with the Classpath Exception | https://openjdk.org/ |
| Debian 12 (bookworm) for 32-bit PCs, with its 6.1 kernel | The system of the machine | The Debian project | Each package has its own license, most of them GPL, LGPL, BSD or MIT | https://www.debian.org/ |
| v86 0.5.476 | Emulator of the machine | The v86 contributors | BSD 2-Clause | https://github.com/copy/v86 |
| SeaBIOS and the VGA BIOS it builds (`seabios.bin`, `vgabios.bin`, taken from the v86 repository) | Firmware of the machine | The SeaBIOS project | LGPL version 3 | https://www.seabios.org/ |
| xterm.js 6.0.0 and its fit add-on 0.11.0 | The terminal of the page | The xterm.js authors | MIT | https://github.com/xtermjs/xterm.js |

The site serves the license texts beside the files: `v86/LICENSE-v86.txt`, `v86/LICENSE-bios.txt` and `xterm/LICENSE-xterm.txt`. Inside the machine, Debian lists the license of each package, OpenJDK among them, in `/usr/share/doc/*/copyright`.

## WebGoat

WebGoat is free software under the GNU General Public License, version 2 or later. The site hands it out as the release file that the WebGoat project published, unchanged: no file inside it is changed, added or removed. The saved moment that the page starts from holds the memory of the machine with WebGoat running.

The source code that belongs to that file is the git tag `v2023.8` of https://github.com/WebGoat/WebGoat.

How WebGoat is started is in `machine/rootfs/etc/systemd/system/webgoat.service`: with the settings `WEBGOAT_HOST` and `WEBWOLF_HOST` that WebGoat offers, so that it answers on the network of the machine, and with options of Java for a machine with one slow processor.

## Files of other projects in this repository

`machine/tools/fs2json.py` comes unchanged from the v86 project (BSD 2-Clause). The page and the build follow the design of the 32-bit Kali machine of [cyber-labs](https://github.com/CUNY-devharsh/cyber-labs), by the same author, under the GNU General Public License.

## Names

OWASP and WebGoat are names of the OWASP Foundation. Java and OpenJDK are trademarks of Oracle. Debian is a trademark of Software in the Public Interest. This is an unofficial copy for teaching. They did not make this site and do not endorse it.
