# Maestro smoke testing

Run against a development build or Android emulator after the API and test database are available.

```bash
maestro test .maestro/01-welcome-login.yaml
```

Required preconditions:

- API reachable from the device/emulator
- Authentication configured in development mode or Supabase staging
- Dedicated test account
- Notification and microphone prompts can be dismissed or granted

The flows are smoke tests, not a substitute for manual accessibility, Together, and permission testing.
