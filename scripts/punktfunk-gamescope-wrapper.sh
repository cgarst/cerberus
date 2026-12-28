#!/bin/sh
# Added by Cerberus: punktfunk's gamescope, drawing the cursor and performance overlay into streams.
# The HDR layer below is for games, not for gamescope itself. Always compositing stops the
# screen flickering when the cursor hides.
unset VK_ADD_IMPLICIT_LAYER_PATH PUNKTFUNK_GAMESCOPE_WSI
exec /usr/bin/punktfunk-gamescope --pipewire-composite-cursor --pipewire-composite-external-overlay --force-composition "$@"
