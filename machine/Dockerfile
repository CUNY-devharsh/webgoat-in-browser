# OWASP WebGoat on a small 32-bit Debian, built to run inside the v86 browser
# emulator (https://github.com/copy/v86). Everything here is 32-bit x86 because
# v86 emulates a 32-bit PC.
#
# WebGoat is one Java program, the same file for every computer. No file of it
# is changed here. What decides the version is Java: the newest Java that
# Debian 12 has for 32-bit PCs is 17, and the last WebGoat that runs on Java 17
# is 2023.8. The releases from 2025 on need Java 23 or newer.

# The 32-bit kernel of Debian 12.
FROM --platform=linux/386 debian:bookworm-slim AS kernel
RUN apt-get update \
 && mkdir /debs && cd /debs \
 && apt-get download "$(apt-cache depends linux-image-686 | awk '/Depends: linux-image-[0-9]/{print $2; exit}')" \
 && ls -l /debs

# WebGoat, checked against its SHA-256, unpacked, and one start on this processor.
# The release is one archive of 118 MB that holds 157 libraries and the classes of
# WebGoat. The page fetches a file of the machine whole when the machine reads it,
# so the archive is unpacked here: the browser then fetches only the libraries that
# WebGoat reads, and no file of the site is over the 100 MB that GitHub allows.
# Spring Boot starts from the unpacked folder as it does from the archive.
FROM --platform=linux/386 debian:bookworm-slim AS app
ARG WEBGOAT_VERSION=2023.8
ARG WEBGOAT_SHA256=43a76e3e478d7db23c2be91005dc744a5b2fad19902ef6fa4c6af7013b9b50d9
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl procps unzip openjdk-17-jre-headless \
 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /opt/webgoat \
 && curl -fsSL --retry 5 -o /opt/webgoat/webgoat.jar "https://github.com/WebGoat/WebGoat/releases/download/v${WEBGOAT_VERSION}/webgoat-${WEBGOAT_VERSION}.jar" \
 && echo "${WEBGOAT_SHA256}  /opt/webgoat/webgoat.jar" | sha256sum -c - \
 && unzip -q /opt/webgoat/webgoat.jar -d /opt/webgoat/app \
 && rm /opt/webgoat/webgoat.jar \
 && grep -q '^Main-Class: org.springframework.boot.loader.JarLauncher' /opt/webgoat/app/META-INF/MANIFEST.MF \
 && test -z "$(find /opt/webgoat/app -type f -size +40M)" \
 && echo "${WEBGOAT_VERSION}" > /opt/webgoat/VERSION
# WebGoat must start and answer on this processor before it goes into the machine.
RUN useradd --system --create-home --home-dir /var/lib/webgoat webgoat \
 && (su webgoat -s /bin/sh -c 'cd /var/lib/webgoat && WEBGOAT_HOST=0.0.0.0 WEBWOLF_HOST=0.0.0.0 java -Xmx256m -XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Dfile.encoding=UTF-8 -cp /opt/webgoat/app org.springframework.boot.loader.JarLauncher > /tmp/first.log 2>&1 &') \
 && ok=0 && for i in $(seq 1 150); do sleep 2; if [ "$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:8080/WebGoat/login)" = 200 ]; then ok=1; break; fi; done \
 && { [ "$ok" = 1 ] || { tail -n 30 /tmp/first.log; exit 1; }; } \
 && curl -fs http://127.0.0.1:8080/WebGoat/login | grep -q 'WebGoat' \
 && curl -fs http://127.0.0.1:8080/WebGoat/registration | grep -qi 'register' \
 && test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9090/WebWolf/login)" = 200 \
 && test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/WebGoat/welcome.mvc)" = 302 \
 && grep -m 1 'Started StartWebGoat' /tmp/first.log \
 && (pkill -u webgoat java || true) && sleep 3 \
 && rm -rf /var/lib/webgoat/.webgoat* /tmp/first.log

FROM --platform=linux/386 debian:bookworm-slim AS vm
ARG DEBIAN_FRONTEND=noninteractive
ARG LAB_TZ=America/New_York

# Leave out documentation and translations.
RUN printf '%s\n' \
      'path-exclude=/usr/share/doc/*' \
      'path-include=/usr/share/doc/*/copyright' \
      'path-exclude=/usr/share/man/*' \
      'path-exclude=/usr/share/locale/*' \
      'path-include=/usr/share/locale/en*' \
      'path-exclude=/usr/share/info/*' \
      > /etc/dpkg/dpkg.cfg.d/lab-slim

# Base system: init, device manager, the pieces the kernel package needs, and
# a few tools for looking around.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      systemd-sysv udev dbus kmod initramfs-tools linux-base zstd \
      adduser tzdata ca-certificates sudo \
      iproute2 iputils-ping procps less nano curl netcat-openbsd \
 && ln -snf "/usr/share/zoneinfo/${LAB_TZ}" /etc/localtime \
 && echo "${LAB_TZ}" > /etc/timezone \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/*.bin /var/log/apt /var/log/dpkg.log

# The kernel, and an initramfs that can mount the root file system over 9p.
# v86 serves the root file system to the guest through a virtio 9p device and
# fetches each file over HTTP the first time the guest reads it.
COPY --from=kernel /debs /tmp/debs
COPY rootfs/usr/local/sbin/lab-prune-modules /usr/local/sbin/lab-prune-modules
RUN chmod +x /usr/local/sbin/lab-prune-modules \
 && printf '%s\n' virtio virtio_ring virtio_pci 9pnet 9pnet_virtio 9p virtio_console \
      >> /etc/initramfs-tools/modules \
 && printf '%s\n' \
      '#!/bin/sh' \
      'case $1 in prereqs) exit 0;; esac' \
      '. /scripts/functions' \
      'if [ "${ROOT}" = "host9p" ]; then' \
      '    mkdir -p ${rootmnt}' \
      '    mount -n -t 9p -o trans=virtio,version=9p2000.L,cache=loose,rw host9p ${rootmnt}' \
      'else' \
      '    . /scripts/local' \
      'fi' \
      > /etc/initramfs-tools/scripts/boot-9p \
 && chmod +x /etc/initramfs-tools/scripts/boot-9p \
 && echo 'BOOT=boot-9p' >> /etc/initramfs-tools/initramfs.conf \
 && sed -i 's/^MODULES=.*/MODULES=list/' /etc/initramfs-tools/initramfs.conf \
 && dpkg -i /tmp/debs/*.deb \
 && rm -rf /tmp/debs \
 && lab-prune-modules \
 && update-initramfs -u \
 && ls -l /boot /vmlinuz /initrd.img

# Java 17, and WebGoat from the stage above.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openjdk-17-jre-headless \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/*.bin /var/log/apt /var/log/dpkg.log \
 && java -version
COPY --from=app /opt/webgoat /opt/webgoat

# The user that runs WebGoat, and the user of the terminal in the page.
RUN useradd --system --create-home --home-dir /var/lib/webgoat --shell /usr/sbin/nologin webgoat \
 && useradd --create-home --shell /bin/bash --groups sudo lab \
 && echo "lab:lab" | chpasswd \
 && passwd -d root \
 && echo "lab ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/lab \
 && chmod 0440 /etc/sudoers.d/lab \
 && touch /home/lab/.hushlogin /root/.hushlogin \
 && chown lab:lab /home/lab/.hushlogin

# Files that make it a lab machine: consoles, banner, the service of WebGoat.
COPY rootfs/ /
RUN chmod +x /usr/local/bin/* /usr/local/sbin/* \
 && printf '127.0.0.1 localhost webgoat\n::1 localhost ip6-localhost ip6-loopback\n' > /etc/hosts.lab \
 && touch /var/log/webgoat.log && chown webgoat:webgoat /var/log/webgoat.log && chmod 644 /var/log/webgoat.log \
 && systemctl enable lab-setup.service webgoat.service serial-getty@hvc0.service serial-getty@ttyS0.service \
 && systemctl mask apt-daily.timer apt-daily-upgrade.timer e2scrub_all.timer \
      fstrim.timer dpkg-db-backup.timer logrotate.timer systemd-tmpfiles-clean.timer \
      systemd-random-seed.service systemd-update-utmp.service systemd-rfkill.socket \
      getty@tty1.service console-getty.service
