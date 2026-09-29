import { K8s } from '@kinvolk/headlamp-plugin/lib';
import Box from '@mui/material/Box';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { KlioFileReferenceState, KlioTlsIdentityFormState } from './klioSecretRefs';
import { RequiredLabel } from './RequiredLabel';

// A single file (CA bundle, ...) projected from a Secret volume: `tls.clientCa`, `tls.serverCa`,
// `s3.customCaBundle`. The CRD accepts any VolumeSource here — the YAML override covers the rest.
export function FileReferenceFields({
  namespace,
  label,
  value,
  onChange,
  idPrefix,
}: {
  namespace: string;
  label: string;
  value: KlioFileReferenceState;
  onChange: (value: KlioFileReferenceState) => void;
  idPrefix: string;
}) {
  const [secrets] = K8s.ResourceClasses.Secret.useList({ namespace });

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2, mt: 2 }}>
      <Typography variant="subtitle2">{label}</Typography>
      <FormControl fullWidth margin="normal">
        <InputLabel id={`${idPrefix}-secret-label`}>
          <RequiredLabel label="Secret" required />
        </InputLabel>
        <Select
          labelId={`${idPrefix}-secret-label`}
          label={<RequiredLabel label="Secret" required />}
          value={value.secretName}
          onChange={e => onChange({ ...value, secretName: e.target.value })}
        >
          {(secrets ?? []).map(secret => (
            <MenuItem key={secret.getName()} value={secret.getName()}>
              {secret.getName()}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <TextField
        fullWidth
        margin="normal"
        label={<RequiredLabel label="Path" required />}
        placeholder="ca.crt"
        value={value.path}
        onChange={e => onChange({ ...value, path: e.target.value })}
      />
    </Box>
  );
}

// A TLS cert+key pair projected from a single Secret volume (e.g. a TLS secret with
// tls.crt/tls.key): `tls.serverIdentity` (Server) / `tls.clientIdentity` (PluginConfiguration).
export function TlsIdentityFields({
  namespace,
  label,
  value,
  onChange,
  idPrefix,
}: {
  namespace: string;
  label: string;
  value: KlioTlsIdentityFormState;
  onChange: (value: KlioTlsIdentityFormState) => void;
  idPrefix: string;
}) {
  const [secrets] = K8s.ResourceClasses.Secret.useList({ namespace });

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2, mt: 2 }}>
      <Typography variant="subtitle2">{label}</Typography>
      <FormControl fullWidth margin="normal">
        <InputLabel id={`${idPrefix}-secret-label`}>
          <RequiredLabel label="Secret" required />
        </InputLabel>
        <Select
          labelId={`${idPrefix}-secret-label`}
          label={<RequiredLabel label="Secret" required />}
          value={value.secretName}
          onChange={e => onChange({ ...value, secretName: e.target.value })}
        >
          {(secrets ?? []).map(secret => (
            <MenuItem key={secret.getName()} value={secret.getName()}>
              {secret.getName()}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        <TextField
          margin="normal"
          label={<RequiredLabel label="Certificate Path" required />}
          placeholder="tls.crt"
          value={value.certPath}
          onChange={e => onChange({ ...value, certPath: e.target.value })}
          sx={{ flex: 1, minWidth: 160 }}
        />
        <TextField
          margin="normal"
          label={<RequiredLabel label="Key Path" required />}
          placeholder="tls.key"
          value={value.keyPath}
          onChange={e => onChange({ ...value, keyPath: e.target.value })}
          sx={{ flex: 1, minWidth: 160 }}
        />
      </Box>
    </Box>
  );
}
