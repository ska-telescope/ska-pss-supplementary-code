#!/bin/bash
# check if network setting at TOPIC (pss02,pss01) or Sharabha 
#       is set to optimal/max values for streaming
# run with ./check_topic_streamset.sh  (chmod +x may be required)

CONFIG_FILE="/etc/sysctl.conf"
echo "Checking sysctl configuration in $CONFIG_FILE"

# Expected sysctl parameters and values
declare -A expected_values=(
    ["net.core.rmem_max"]="268435456"
    ["net.core.wmem_max"]="268435456"
    ["net.core.netdev_max_backlog"]="65536"
)

warnings=0

# Check if configuration file is readable
if [[ ! -r "$CONFIG_FILE" ]]; then
    echo "ERROR: Cannot read $CONFIG_FILE"
    exit 2
fi

# Loop through all expected parameters
for key in "${!expected_values[@]}"; do
    expected="${expected_values[$key]}"

    # Extract the last active value for this parameter
    actual=$(awk -F '=' -v key="$key" '
        # Skip commented-out lines
        /^[[:space:]]*#/ { next }

        # Process only lines containing an equals sign
        NF >= 2 {
            k = $1
            # correct for whitespace and remove inline comments with global substitution
            gsub(/[[:space:]]/, "", k)

            # Check if parameter name matches
            if (k == key) {
                v = $2
                sub(/#.*/, "", v)          # Remove inline comments
                gsub(/[[:space:]]/, "", v) # Remove whitespace
                actual = v                 # Remember last matching value
                found = 1
            }
        }

        # Print the last matching value
        END {
            if (found) print actual
        }
    ' "$CONFIG_FILE")

    # Check for missing or incorrect values
    # The -z operator checks whether a string has zero length
    if [[ -z "$actual" ]]; then
        echo "WARNING: $key is missing (expected: $expected)"
        ((warnings++))
    elif [[ "$actual" != "$expected" ]]; then
        echo "WARNING: $key has value '$actual' (expected: $expected)"
        ((warnings++))
    else
        echo "OK: $key = $expected"
    fi
done

# Report final result
echo
if (( warnings > 0 )); then
    echo "FAILED: $warnings configuration issue(s) found."
    exit 1
else
    echo "SUCCESS: All sysctl values are correct."
    exit 0
fi