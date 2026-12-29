import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ProfileSummary } from '../../api/models';
import { Colors, Radii } from '../../theme';
import { Btn, Icon, Row, T } from '../../ui/kit';

/** One button per profile: side by side, or two to a row from four. */
export function ProfileButtons({
  profiles,
  selectedId,
  icon,
  disabled,
  onPick,
}: {
  profiles: ProfileSummary[];
  /** The active profile, or the one being woken into. */
  selectedId?: string | null;
  icon: string;
  disabled?: boolean;
  onPick: (id: string) => void;
}) {
  const columns = profiles.length > 3 ? 2 : profiles.length;
  const rows: ProfileSummary[][] = [];
  for (let i = 0; i < profiles.length; i += columns) rows.push(profiles.slice(i, i + columns));

  return (
    <View style={styles.rows}>
      {rows.map((row) => (
        <Row key={row[0].id}>
          {row.map((profile) => {
            const selected = profile.id.toLowerCase() === selectedId?.toLowerCase();
            return (
              <Btn
                key={profile.id}
                variant={selected ? 'glassProminent' : 'glass'}
                tint="#1283d6"
                radius={Radii.lg}
                feel="medium"
                disabled={disabled}
                selected={selected}
                onPress={() => {
                  if (!selected) onPick(profile.id);
                }}
                style={styles.button}
                contentStyle={styles.content}
              >
                <Icon name={selected ? 'checkmark' : icon} color={Colors.textBright} />
                <T s="subheadline" bold numberOfLines={1} adjustsFontSizeToFit>
                  {profile.name}
                </T>
              </Btn>
            );
          })}
        </Row>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 8 },
  button: { flex: 1 },
  content: { flexDirection: 'column', gap: 4, minHeight: 64 },
});
