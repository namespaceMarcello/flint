# Fizzy's and Writebook's own command lines: the bot reads and writes through them.
FROM debian:trixie-slim

ADD --checksum=sha256:88ce566a043ed9049b69ba2e854453031e0684382907138dc329bd03cf990d50 https://github.com/basecamp/fizzy-cli/releases/download/v4.1.0/fizzy_4.1.0_linux_amd64.tar.gz /tmp/fizzy.tar.gz
ADD --checksum=sha256:722c0e30e333b94d021fdbebc09a8ad10297699ce1ea8002397969882c3a80bd https://github.com/basecamp/writebook-cli/releases/download/v0.5.0/writebook-x86_64-unknown-linux-gnu.tar.gz /tmp/writebook.tar.gz

RUN tar -xzf /tmp/fizzy.tar.gz -C /usr/local/bin fizzy && \
    tar -xzf /tmp/writebook.tar.gz -C /usr/local/bin writebook && \
    rm /tmp/*.tar.gz
