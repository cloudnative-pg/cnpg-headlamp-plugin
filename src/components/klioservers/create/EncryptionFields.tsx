import { Icon } from '@iconify/react';
import { K8s } from '@kinvolk/headlamp-plugin/lib';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useSnackbar } from 'notistack';
import { useState } from 'react';
import {
  GENERATED_ENCRYPTION_KEY_PATH,
  GENERATED_IDENTITY_PATH,
  generateKlioEncryptionKeys,
} from '../../common/klioEncryptionKeys';
import { RequiredLabel } from '../../common/RequiredLabel';
import { KlioEncryptionFormState } from './types';

function downloadText(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function ExistingSecretFields({
  namespace,
  value,
  onChange,
  idPrefix,
}: {
  namespace: string;
  value: KlioEncryptionFormState;
  onChange: (value: KlioEncryptionFormState) => void;
  idPrefix: string;
}) {
  const [secrets] = K8s.ResourceClasses.Secret.useList({ namespace });

  return (
    <>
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
          label={<RequiredLabel label="Encryption Key Path" required />}
          placeholder="encryption-key"
          value={value.keyPath}
          onChange={e => onChange({ ...value, keyPath: e.target.value })}
          sx={{ flex: 1, minWidth: 160 }}
        />
        <TextField
          margin="normal"
          label={<RequiredLabel label="Identity Path" required />}
          placeholder="identity"
          value={value.identityPath}
          onChange={e => onChange({ ...value, identityPath: e.target.value })}
          sx={{ flex: 1, minWidth: 160 }}
        />
      </Box>
    </>
  );
}

function GeneratedKeys({
  value,
  onChange,
  secretName,
  filePrefix,
  idPrefix,
}: {
  value: KlioEncryptionFormState;
  onChange: (value: KlioEncryptionFormState) => void;
  secretName: string;
  filePrefix: string;
  idPrefix: string;
}) {
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { enqueueSnackbar } = useSnackbar();

  async function copyPublicKey(publicKey: string) {
    try {
      // `navigator.clipboard` is missing on plain HTTP, which also ends up in the catch.
      await navigator.clipboard.writeText(publicKey);
      enqueueSnackbar('Public key copied', { variant: 'success' });
    } catch {
      enqueueSnackbar('Could not copy to the clipboard', { variant: 'error' });
    }
  }

  async function generate() {
    setGenerating(true);
    setError(null);
    try {
      // A new pair invalidates any copy saved of the previous one: ask again.
      onChange({ ...value, generated: await generateKlioEncryptionKeys(), keysSaved: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Key generation failed.');
    } finally {
      setGenerating(false);
    }
  }

  const keys = value.generated;
  const identityFile = `${filePrefix}-identity.txt`;
  const keyFile = `${filePrefix}-encryption-key.age`;

  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        A random encryption key, encrypted with a new Age identity and stored in Secret{' '}
        <code>{secretName}</code> (keys <code>{GENERATED_ENCRYPTION_KEY_PATH}</code> and{' '}
        <code>{GENERATED_IDENTITY_PATH}</code>). The Secret is not deleted with the server.
      </Typography>
      {error && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
      {!keys ? (
        <Button variant="outlined" sx={{ mt: 2 }} disabled={generating} onClick={generate}>
          Generate keys
        </Button>
      ) : (
        <>
          <Alert severity="error" sx={{ mt: 2 }}>
            <AlertTitle>Store both files outside this cluster now</AlertTitle>
            Losing the identity or the encrypted key makes every backup encrypted with them
            permanently unrecoverable. There is no key recovery mechanism.
          </Alert>
          <Typography variant="body2" sx={{ mt: 2 }}>
            Public key (shortened):{' '}
            <code>
              {keys.recipient.slice(0, 24)}…{keys.recipient.slice(-12)}
            </code>
            <Tooltip title="Copy full public key">
              <IconButton
                size="small"
                aria-label="Copy full public key"
                sx={{ ml: 0.5 }}
                onClick={() => copyPublicKey(keys.recipient)}
              >
                <Icon icon="mdi:content-copy" width={16} height={16} />
              </IconButton>
            </Tooltip>
          </Typography>
          <TextField
            fullWidth
            multiline
            maxRows={6}
            margin="normal"
            label="Identity"
            value={keys.identity}
            InputProps={{ readOnly: true, sx: { fontFamily: 'monospace', fontSize: 12 } }}
          />
          <TextField
            fullWidth
            multiline
            margin="normal"
            label="Encrypted key"
            value={keys.encryptionKey}
            InputProps={{ readOnly: true, sx: { fontFamily: 'monospace', fontSize: 12 } }}
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1 }}>
            <Button variant="outlined" onClick={() => downloadText(identityFile, keys.identity)}>
              Download {identityFile}
            </Button>
            <Button variant="outlined" onClick={() => downloadText(keyFile, keys.encryptionKey)}>
              Download {keyFile}
            </Button>
            <Button color="warning" disabled={generating} onClick={generate}>
              Regenerate
            </Button>
          </Box>
          <FormControlLabel
            sx={{ mt: 1 }}
            control={
              <Checkbox
                id={`${idPrefix}-saved`}
                checked={value.keysSaved}
                onChange={e => onChange({ ...value, keysSaved: e.target.checked })}
              />
            }
            label="I have stored a copy of both files outside this cluster"
          />
        </>
      )}
    </>
  );
}

/**
 * `tier1.encryption`/`tier2.encryption`: the Age-encrypted key plus the identity file that
 * decrypts it, projected from a single Secret — generated here, or an existing one.
 * `allowGenerate` is false where fresh keys would be wrong (a read-only server's Tier 2).
 */
export function EncryptionFields({
  namespace,
  label,
  value,
  onChange,
  idPrefix,
  allowGenerate,
  generatedSecretName,
  filePrefix,
}: {
  namespace: string;
  label: string;
  value: KlioEncryptionFormState;
  onChange: (value: KlioEncryptionFormState) => void;
  idPrefix: string;
  allowGenerate: boolean;
  generatedSecretName: string;
  filePrefix: string;
}) {
  const generate = allowGenerate && value.source === 'generate';

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2, mt: 2 }}>
      <Typography variant="subtitle2">{label}</Typography>
      {allowGenerate && (
        <RadioGroup
          row
          aria-label={`${label} key source`}
          value={value.source}
          onChange={e =>
            onChange({ ...value, source: e.target.value as KlioEncryptionFormState['source'] })
          }
        >
          <FormControlLabel value="generate" control={<Radio />} label="Generate new keys" />
          <FormControlLabel value="existing" control={<Radio />} label="Use an existing Secret" />
        </RadioGroup>
      )}
      {generate ? (
        <GeneratedKeys
          value={value}
          onChange={onChange}
          secretName={generatedSecretName}
          filePrefix={filePrefix}
          idPrefix={idPrefix}
        />
      ) : (
        <ExistingSecretFields
          namespace={namespace}
          value={value}
          onChange={onChange}
          idPrefix={idPrefix}
        />
      )}
    </Box>
  );
}
