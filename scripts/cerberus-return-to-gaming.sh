#!/usr/bin/env bash
# "Return to Gaming Mode" from any desktop. The nested desktop is already inside Game Mode, so
# there it only logs out; elsewhere it switches session as Bazzite does.
case ${XDG_RUNTIME_DIR-} in
    */nested_plasma) exec qdbus-qt6 org.kde.Shutdown /Shutdown org.kde.Shutdown.logout ;;
esac
exec /usr/bin/return-to-gamemode
