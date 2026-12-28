export async function applyVoiceCommand(
  result: VoiceInterpretation,
  options: ApplyVoiceCommandOptions
) {
  switch (result.intent) {
    case 'create_task':
      return createTaskFromVoice(result.fields);

    case 'create_expense':
      return createExpenseFromVoice(result.fields);

    case 'complete_task':
      return completeTaskFromVoice(result.fields, options);

    case 'log_habit':
      return logHabitFromVoice(result.fields, options);

    case 'update_goal':
      return updateGoalFromVoice(result.fields, options);

    case 'create_reminder':
      return createReminderFromVoice(result.fields);

    default:
      throw new Error('Unsupported voice command.');
  }
}