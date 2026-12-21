#!/usr/bin/env bash
set -eu

usage='Usage: dispatch.sh <agent> <mode> <card-file> [options]'
die() { printf '%s\n' "$*" >&2; exit 2; }
script_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$script_dir/models.conf"

(( $# >= 3 )) || die "$usage"
orig_args=("$@")
agent=$1 mode=$2 card=$3
shift 3
case $agent in
    flash|luna|sol|astra|orion|vega|neon|carbon) ;;
    opus|sonnet) die 'Renamed roles: use orion (model opus) or vega (model sonnet)' ;;
    *) die "Unknown agent: $agent" ;;
esac
case $mode in read|spec|work|plan|review|room) ;; *) die "Unknown mode: $mode" ;; esac
[[ -f $card ]] || die "Card file not found: $card"
card=$(cygpath -am -- "$card")
card_name=${card##*/}
card_name=${card_name%.*}
engine=${engines[${agent^^}]}
model=${models[${agent^^}]}

level= out= resume= room= limit= dry_run=0 channel= auto_fallback=0
watch_paths=() add_dirs=()
while (( $# )); do
    option=$1
    shift
    case $option in
        --dry-run) dry_run=1; continue ;;
        --level|--out|--watch|--resume|--room|--add-dir|--limit|--channel)
            (( $# )) && [[ -n $1 && $1 != --* ]] || die "$option requires a value"
            ;;
        *) die "Unknown option: $option" ;;
    esac
    case $option in
        --level) level=$1 ;;
        --out) out=$1 ;;
        --watch) watch_paths+=("$(cygpath -au -- "$1")") ;;
        --resume) resume=$1 ;;
        --room) room=$(cygpath -au -- "$1") ;;
        --add-dir) add_dirs+=("--add-dir" "$(cygpath -am -- "$1")") ;;
        --limit) limit=$1 ;;
        --channel) channel=$1 ;;
    esac
    shift
done

case $level in ''|low|medium|high) ;; *) die '--level must be low, medium, or high' ;; esac
if [[ $mode == work && -z $level ]]; then die 'work mode requires --level low|medium|high'; fi
if [[ $mode == room && -z $room ]]; then die 'room mode requires --room <dir>'; fi
if [[ $mode != room && -n $room ]]; then die '--room is only valid in room mode'; fi
if [[ $engine != agy && ${#add_dirs[@]} -gt 0 ]]; then die '--add-dir is only valid for agy'; fi
if [[ $engine != claude && -n $channel ]]; then die '--channel is only valid for Claude agents (orion, vega)'; fi
if [[ -n $channel && ! -v claude_dirs[$channel] ]]; then die "Unknown channel: $channel (see claude_order in models.conf)"; fi
if [[ -z $level ]]; then
    case $mode:$agent in
        read:flash) ;;
        plan:*|room:*|spec:astra) level=high ;;
        *) level=medium ;;
    esac
fi
if [[ -z $limit ]]; then
    if [[ $mode == work ]]; then limit=${work_minutes[$level]}; else limit=${mode_minutes[$mode]}; fi
fi
[[ $limit =~ ^[1-9][0-9]{0,8}$ ]] || die '--limit must be a positive whole number of minutes (up to 9 digits)'
model=${model//\{level\}/$level}

runs_dir=tmp/agent-runs
held_locks=()
cleanup() {
    for lock_path in "${held_locks[@]}"; do rmdir -- "$lock_path"; done
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
session_id= pi_dir= watch_default=0 member_file= member_channel= new_session=0
explicit_channel=$channel
# Claude channels locked by a Usage Policy / refusal_guard block (one per line: channel<TAB>time<TAB>note).
# A relay may lock the whole channel on this machine, so a listed channel gets no more requests until the user
# deletes its line.
blocked_file=$runs_dir/blocked-channels.txt
channel_blocked() {
    [[ -f $blocked_file ]] && awk -v c="$1" '{ sub(/\r$/, "") } $1 == c { found = 1 } END { exit !found }' "$blocked_file"
}
if [[ -n $resume ]]; then
    [[ $resume != */* && $resume != *\\* && $resume != . && $resume != .. ]] || die 'Invalid run ID'
    previous_meta=$runs_dir/$resume/meta
    [[ -f $previous_meta ]] || die "Run not found: $resume"
    previous_agent= previous_engine= previous_channel=
    watch_paths=()
    while IFS='=' read -r key value; do
        case $key in
            agent) previous_agent=$value ;;
            engine) previous_engine=$value ;;
            session_id) session_id=$value ;;
            pi_dir) pi_dir=$value ;;
            channel) previous_channel=$value ;;
            watch_default) watch_default=$value ;;
            watch) watch_paths+=("$value") ;;
        esac
    done < "$previous_meta"
    [[ $previous_agent == "$agent" && $previous_engine == "$engine" ]] || die 'Resume requires the original agent and engine'
    if [[ $engine == pi && ( -z $session_id || ! -d $pi_dir ) ]]; then die 'Previous Pi session is missing'; fi
    if [[ $engine == claude ]]; then
        [[ -n $session_id && -n $previous_channel ]] || die 'Previous Claude session is missing'
        [[ -z $channel || $channel == "$previous_channel" ]] || die 'Resume must stay on the original channel'
        channel=$previous_channel
    fi
fi
if [[ $mode == work && ${#watch_paths[@]} == 0 ]]; then
    watch_default=1
    watch_paths=("$PWD")
fi
if [[ -n $room ]]; then
    member_file=$room/sessions/$agent.id
    if (( ! dry_run )); then
        mkdir -p -- "${member_file%/*}"
        mkdir -- "$member_file.lock" 2>/dev/null || die "Cannot lock room member: $member_file"
        held_locks+=("$member_file.lock")
    fi
    if [[ -z $resume && -f $member_file ]]; then
        member_channel=
        {
            IFS= read -r session_id
            case $engine in
                pi) IFS= read -r pi_dir || : ;;
                claude) IFS= read -r member_channel || : ;;
            esac
        } < "$member_file"
        if [[ $engine == claude ]]; then
            # A Claude session lives in one channel; switching channel starts a new session.
            if [[ -z $channel ]]; then channel=$member_channel; fi
            if [[ $channel != "$member_channel" ]]; then session_id=; fi
        fi
    fi
fi
if [[ $engine == claude ]]; then
    channel=${channel:-${claude_order[0]}}
    if [[ -z $explicit_channel && -z $resume ]]; then auto_fallback=1; fi
    if channel_blocked "$channel"; then
        (( auto_fallback )) || die "BLOCKED: channel $channel is listed in $blocked_file; use another channel or a non-Claude agent, and delete the line once the relay lifts the block"
        blocked_channel=$channel channel=
        for next in "${claude_order[@]}"; do
            if ! channel_blocked "$next"; then channel=$next; break; fi
        done
        [[ -n $channel ]] || die "BLOCKED: every Claude channel is listed in $blocked_file; send the card to a non-Claude agent"
        printf 'SKIP: channel %s is listed in %s, using %s\n' "$blocked_channel" "$blocked_file" "$channel" >&2
        # A room member moved to another channel starts a new session there.
        if [[ -n $member_channel && $channel != "$member_channel" ]]; then session_id=; fi
    fi
fi

if (( ! dry_run )); then mkdir -p -- "$runs_dir"; fi
while :; do
    run_id=$(date '+%Y%m%d-%H%M%S')-$agent-$mode-$card_name
    run_dir=$runs_dir/$run_id
    if (( dry_run )) || mkdir -- "$run_dir" 2>/dev/null; then break; fi
    [[ -d $run_dir ]] || die "Cannot create run directory: $run_dir"
    sleep 1
done
reply=${out:-$run_dir/reply.txt}

if [[ $engine == pi ]]; then
    pi_dir=${pi_dir:-${room:+$room/sessions}}
    pi_dir=${pi_dir:-$PWD/$run_dir}
fi
if [[ ( $engine == pi || $engine == claude ) && -z $session_id ]]; then
    random_id=$(od -An -N16 -tx1 /dev/urandom)
    random_id=${random_id//[[:space:]]/}
    session_id=${random_id:0:8}-${random_id:8:4}-4${random_id:13:3}-8${random_id:17:3}-${random_id:20:12}
    new_session=1
fi

rules_file=$script_dir/subagent-rules.md
[[ -f $rules_file ]] || die "Rules file not found: $rules_file"
section() { awk -v m="$1" '{ sub(/\r$/, "") } $1 == "##" { f = ($2 == m); next } f' "$rules_file"; }
instructions=$(section all; section "$mode")
[[ -n $instructions ]] || die "No rules found in $rules_file"
tools=read,ls,find,grep sandbox=read-only claude_tools=Read,Grep,Glob
case $mode in
    work) tools=read,write,edit,bash,ls,find,grep sandbox=workspace-write ;;
    read) tools=read,bash,ls,find,grep claude_tools=Read,Bash,Grep,Glob ;;
esac
prompt=$(printf 'ROLE: %s, mode %s.\n%s\nYour full task card is in the file %s. Read it first and follow it exactly.' "${agent^^}" "$mode" "$instructions" "$card")

case $engine in
    pi)
        command=(timeout "${limit}m" pi -p --no-context-files --no-mcp --tools "$tools"
            --session-dir "$(cygpath -am -- "$pi_dir")" --session-id "$session_id" --model "$model")
        if [[ -n $level ]]; then command+=(--thinking "$level"); fi
        command+=("$prompt")
        ;;
    codex)
        # multi_agent off: the subagent cannot start agents of its own.
        if [[ -n $session_id ]]; then
            command=(timeout "${limit}m" codex exec resume -c "sandbox_mode=$sandbox")
        else
            if [[ -n $resume ]]; then printf '%s\n' 'WARN: codex continuity unavailable; room log must carry context' >&2; fi
            command=(timeout "${limit}m" codex exec -s "$sandbox")
        fi
        # approval_policy=never: nobody is there to approve, so out-of-sandbox actions fail instead of hanging.
        command+=(--skip-git-repo-check --disable multi_agent --json -o "$reply"
            -m "$model" -c "model_reasoning_effort=$level" -c approval_policy=never)
        if [[ -n $session_id ]]; then command+=("$session_id"); fi
        command+=("$prompt")
        ;;
    claude)
        # Drop the caller's Claude/Anthropic variables (a coordinator running in Claude Code passes its own
        # base URL and key down), so each channel's own settings.json decides where requests go.
        claude_env=()
        for name in $(compgen -e); do
            case $name in CLAUDE_CODE_GIT_BASH_PATH) ;; ANTHROPIC_*|CLAUDE*) claude_env+=(-u "$name") ;; esac
        done
        claude_dir=${claude_dirs[$channel]}
        if [[ -n $claude_dir ]]; then claude_env+=("CLAUDE_CONFIG_DIR=$(cygpath -am -- "$claude_dir")"); fi
        # Keep the full tool list (a relay rejects trimmed lists via --tools as "not the official client");
        # read-only modes only approve the listed tools and deny the rest. No MCP and no Agent tool:
        # no nested agents, no Kettu start_session.
        command=(timeout "${limit}m" env "${claude_env[@]}" claude -p --model "$model" --effort "$level"
            --strict-mcp-config --disallowedTools Agent)
        if [[ $mode == work ]]; then
            command+=(--permission-mode bypassPermissions)
        else
            command+=(--permission-mode dontAsk --allowedTools "$claude_tools")
        fi
        if (( new_session )); then command+=(--session-id "$session_id"); else command+=(--resume "$session_id"); fi
        command+=(-- "$prompt")
        ;;
    agy)
        if [[ -n $resume && -z $session_id ]]; then
            printf '%s\n' 'WARN: agy continuity unavailable; room log must carry context' >&2
        fi
        command=(timeout "${limit}m" agy --model "$model" --dangerously-skip-permissions "${add_dirs[@]}")
        if [[ -n $session_id ]]; then command+=(--conversation "$session_id"); fi
        command+=(--output-format json --print-timeout "$((limit - 1))m" -p "$prompt")
        ;;
    *) die "Unknown engine in models.conf: $engine" ;;
esac

if (( dry_run )); then
    printf 'agent=%s engine=%s model=%s level=%s mode=%s limit=%sm\n' \
        "$agent" "$engine${channel:+:$channel}" "$model" "${level:-default}" "$mode" "$limit"
    if (( auto_fallback )); then printf 'on failure: retry once on the other channel (%s)\n' "${claude_order[*]}"; fi
    printf 'card=%q run-id=%q reply=%q\n' "$card" "$run_id" "$reply"
    if (( watch_default )); then printf 'default watch excludes .git, node_modules, tmp/agent-runs\n'; fi
    for path in "${watch_paths[@]}"; do printf 'watch=%q\n' "$path"; done
    printf 'command:'
    printf ' %q' "${command[@]}"
    printf ' < /dev/null\n'
    exit 0
fi

if [[ -n $session_id ]]; then
    [[ $session_id =~ ^[[:alnum:]_-]+$ ]] || die 'Invalid session ID'
    session_lock=$runs_dir/.session-$engine-$session_id.lock
    mkdir -- "$session_lock" 2>/dev/null || die "Cannot lock session: $session_id"
    held_locks+=("$session_lock")
fi
mkdir -p -- "$(dirname -- "$reply")"
if [[ $engine == codex ]]; then : > "$reply"; fi
raw=$run_dir/engine.stdout
errors=$run_dir/engine.stderr
start=$run_dir/start
rc=
write_meta() {
    {
        printf 'agent=%s\nengine=%s\nmodel=%s\nlevel=%s\nmode=%s\ncard=%s\n' \
            "$agent" "$engine" "$model" "${level:-default}" "$mode" "$card"
        printf 'watch_default=%s\npi_dir=%s\nchannel=%s\nsession_id=%s\nrc=%s\n' \
            "$watch_default" "$pi_dir" "$channel" "$session_id" "$rc"
        for path in "${watch_paths[@]}"; do printf 'watch=%s\n' "$path"; done
    } > "$run_dir/meta.next"
    mv -f -- "$run_dir/meta.next" "$run_dir/meta"
}
write_meta
start_iso=$(date '+%Y-%m-%dT%H:%M:%S%z')
: > "$start"
SECONDS=0
rc=0
"${command[@]}" < /dev/null > "$raw" 2> "$errors" || rc=$?
elapsed=$SECONDS

changed= changed_file=
if [[ $mode == work ]]; then
    stamp=$PWD/$start
    if (( watch_default )); then
        if (( rc == 124 )); then
            changed=$(cd -- "${watch_paths[0]}" && find . \
                \( -name .git -o -name node_modules -o -name .venv -o -name __pycache__ -o -path './tmp/agent-runs' \) -prune -o \
                -type f -newer "$stamp" -print -quit) 2>> "$errors" || :
        fi
    else
        changed_file=$run_dir/changed.txt
        : > "$changed_file"
        for path in "${watch_paths[@]}"; do
            [[ -e $path ]] || continue
            find "$path" -type f -newer "$stamp" -print >> "$changed_file" 2>> "$errors" || :
        done
        changed=$(head -n 1 -- "$changed_file")
    fi
fi

captured=
case $engine in
    pi|claude) cp -- "$raw" "$reply" ;;
    codex)
        # codex wrote the reply itself (-o); its JSONL events carry the thread id for later rounds.
        captured=$(grep -o -m 1 '"thread_id": *"[^"]*"' "$raw" | cut -d'"' -f4) || captured=
        ;;
    agy)
        : > "$reply"
        if [[ -s $raw ]]; then
            captured=$(DISPATCH_RAW="$(cygpath -am -- "$raw")" DISPATCH_REPLY="$(cygpath -am -- "$reply")" \
                powershell.exe -NoProfile -NonInteractive -Command '
                    $ErrorActionPreference = "Stop"
                    $result = [IO.File]::ReadAllText($env:DISPATCH_RAW) | ConvertFrom-Json
                    [IO.File]::WriteAllText($env:DISPATCH_REPLY, [string]$result.response, [Text.UTF8Encoding]::new($false))
                    [Console]::Write([string]$result.conversation_id)
                ' 2>> "$errors") || captured=
        fi
        ;;
esac
if [[ -n $captured ]]; then session_id=$captured; fi
if [[ ( $engine == agy || $engine == codex ) && -z $session_id && ( $mode == room || $rc == 124 ) && -z $resume ]]; then
    printf 'WARN: %s continuity unavailable; room log must carry context\n' "$engine" >&2
fi
if [[ -n $member_file && -n $session_id ]]; then
    {
        printf '%s\n' "$session_id"
        case $engine in
            pi) printf '%s\n' "$pi_dir" ;;
            claude) printf '%s\n' "$channel" ;;
        esac
    } > "$member_file.$run_id.next"
    mv -f -- "$member_file.$run_id.next" "$member_file"
fi
write_meta

result=20
case $rc in
    0) if [[ -s $reply ]]; then status=OK; result=0; else status=NO_OUTPUT; fi ;;
    124) if [[ -n $changed ]]; then status=TIMEOUT_PROGRESS; result=10; else status=TIMEOUT_NO_PROGRESS; fi ;;
    *) status=ERROR ;;
esac
policy_pattern='refusal[_ ]guard|policy_blocked|usage policy|previously refused this pattern'
if (( result == 20 )) && [[ $engine == claude ]]; then
    # Only the tail of a failed run is checked, so a reply that merely discusses the policy is not a block.
    policy_hit=$({ tail -n 5 -- "$raw"; tail -n 20 -- "$errors"; } 2>/dev/null | grep -o -i -E "$policy_pattern" | head -n 1) || :
    if [[ -n $policy_hit ]]; then
        status=POLICY_BLOCKED
        if [[ ! -s $blocked_file ]]; then
            printf '# channel\ttime\tnote (delete a line once the relay lifts the block)\n' > "$blocked_file"
        fi
        printf '%s\t%s\t%s\n' "$channel" "$(date '+%Y-%m-%d %H:%M')" "$policy_hit; $agent $mode run=$run_id" >> "$blocked_file"
    fi
fi

log=$runs_dir/runs.tsv
lock=$runs_dir/.runs-tsv-lock
for ((attempt=0; attempt<100; attempt++)); do
    if mkdir -- "$lock" 2>/dev/null; then
        held_locks+=("$lock")
        break
    fi
    sleep 0.1
done
if (( attempt == 100 )); then die "Cannot lock run log: $log"; fi
{
    if [[ ! -s $log ]]; then
        printf '%s\n' $'start_iso\trun_id\tagent\tengine\tmodel\tlevel\tmode\tcard\tseconds\tstatus\treply_path'
    fi
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
        "$start_iso" "$run_id" "$agent" "$engine${channel:+:$channel}" "$model" "${level:-default}" "$mode" "$card" \
        "$elapsed" "$status" "$reply"
} >> "$log"
changed_note=
if [[ -n $changed_file ]]; then
    sed -n '1,20p' -- "$changed_file" | sed 's/^/CHANGED: /'
    changed_note=" changed=$(wc -l < "$changed_file") list=$changed_file"
elif [[ $mode == work ]]; then
    printf '%s\n' 'CHANGED: not listed (no --watch given; pass each editable file with --watch)'
fi
printf 'STATUS: %s run-id=%s seconds=%s reply=%s%s\n' "$status" "$run_id" "$elapsed" "$reply" "$changed_note"
if [[ $status == POLICY_BLOCKED ]]; then
    # Never replay a just-refused card as is: the coordinator trims it for another channel or reroutes it.
    printf 'POLICY_BLOCKED: %s channel %s recorded in %s; trim the card before another channel or send it to a non-Claude agent\n' \
        "$agent" "$channel" "$blocked_file" >&2
elif (( result == 20 && auto_fallback )); then
    # Pre-approved: a failed Claude (ORION / VEGA) run is retried once, same card, on the other channel.
    for next in "${claude_order[@]}"; do
        if [[ $next != "$channel" ]] && ! channel_blocked "$next"; then
            printf 'FALLBACK: %s channel %s failed (%s), retrying on %s\n' "$agent" "$channel" "$status" "$next"
            cleanup
            held_locks=()
            exec bash "${BASH_SOURCE[0]}" "${orig_args[@]}" --channel "$next"
        fi
    done
fi
exit "$result"
