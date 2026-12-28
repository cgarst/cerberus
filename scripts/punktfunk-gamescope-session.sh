# Added by Cerberus: run Game Mode in punktfunk's gamescope. Delete to go back to the system's.
if [ -x /usr/bin/punktfunk-gamescope ]; then
    GAMESCOPE_BIN="$HOME/.config/gamescope-session-plus/punktfunk-gamescope-wrapper"
    # Games hand HDR to gamescope through a Vulkan layer, which has to match it. These are what
    # punktfunk sets in sessions it starts itself.
    if [ -f /usr/lib/punktfunk/vulkan/implicit_layer.d/punktfunk_gamescope_wsi.json ]; then
        VK_ADD_IMPLICIT_LAYER_PATH=/usr/lib/punktfunk/vulkan/implicit_layer.d
        PUNKTFUNK_GAMESCOPE_WSI=1
        DISABLE_GAMESCOPE_WSI=1
        ENABLE_GAMESCOPE_WSI=0
        DXVK_HDR=1
    fi
fi
