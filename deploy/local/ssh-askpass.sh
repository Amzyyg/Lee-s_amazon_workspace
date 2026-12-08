#!/bin/sh
exec '/c/Program Files/nodejs/node.exe' "${0%/*}/ssh-password.cjs" "$@"
